/**
 * Applying a reconciliation decision (§10.2).
 *
 * Shared by the CLI (`scripts/ingest/reconcile.mjs --accept 12`) and the review
 * queue at /internal/reconciliation, so a decision made in a terminal and one
 * made in a browser cannot drift apart. Every function takes an open
 * database handle.
 */

/** Postgres equivalent of SQLite's datetime('now') — UTC, 'YYYY-MM-DD HH:MM:SS'. */
const NOW = "to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')";

/**
 * Accept a candidate: the work gets the Q-number, is marked human-reviewed,
 * and every rival candidate for that work is rejected by implication.
 *
 * @param {any} db
 * @param {number} candidateId
 */
export async function acceptCandidate(db, candidateId) {
  const candidate = await db
    .prepare("SELECT * FROM reconciliation_candidates WHERE id = ?")
    .get(candidateId);
  if (!candidate) throw new Error(`no candidate ${candidateId}`);

  await db.prepare(
    `UPDATE works SET wikidata_qid = ?, catalogue_status = 'reviewed',
                      updated_at = ${NOW}
      WHERE id = ?`,
  ).run(candidate.qid, candidate.work_id);
  await db.prepare(
    "INSERT INTO work_identifiers (work_id, scheme, value) VALUES (?, 'wikidata', ?) ON CONFLICT DO NOTHING",
  ).run(candidate.work_id, candidate.qid);
  await db.prepare("UPDATE reconciliation_candidates SET status = 'accepted' WHERE id = ?").run(
    candidateId,
  );
  await db.prepare(
    `UPDATE reconciliation_candidates SET status = 'rejected'
      WHERE work_id = ? AND id <> ? AND status = 'pending'`,
  ).run(candidate.work_id, candidateId);

  return candidate;
}

/**
 * Reject a candidate. When it was the last one standing, the work is marked
 * reviewed-but-unmatched rather than left in the queue forever: "a person
 * looked and there is no match" is a real, useful state.
 *
 * @param {any} db
 * @param {number} candidateId
 */
export async function rejectCandidate(db, candidateId) {
  const candidate = await db
    .prepare("SELECT work_id FROM reconciliation_candidates WHERE id = ?")
    .get(candidateId);
  if (!candidate) return;

  await db.prepare("UPDATE reconciliation_candidates SET status = 'rejected' WHERE id = ?").run(
    candidateId,
  );
  const remaining = (await db
    .prepare(
      `SELECT COUNT(*) AS n FROM reconciliation_candidates
        WHERE work_id = ? AND status = 'pending'`,
    )
    .get(candidate.work_id)).n;
  if (!remaining) {
    await db.prepare(
      "UPDATE works SET catalogue_status = 'reviewed' WHERE id = ? AND wikidata_qid IS NULL",
    ).run(candidate.work_id);
  }
}

/**
 * Flag works whose Q-number the source gave to more than one object.
 *
 * A Q-number identifies one physical work, so two catalogue rows carrying the
 * same one is the pooled-reviews failure the thresholds exist to prevent — except
 * arriving from the museum's own data rather than from a bad match, which is why
 * nothing in the scoring path catches it. Three such collisions are present in the
 * committed Met catalogue; one was found by grading the reconciler against it.
 *
 * Deliberately does not pick a winner. Which row keeps the Q-number needs the
 * accession number checked against Wikidata, and guessing between two real objects
 * is exactly what §10.2 forbids a machine to do. Marking them `conflicted` puts
 * them in the queue at /internal/reconciliation that a person already works.
 *
 * @returns {Promise<{flagged: number, qids: string[]}>}
 */
export async function flagDuplicateQids(db) {
  const duplicates = (await db
    .prepare(
      `SELECT wikidata_qid FROM works
        WHERE wikidata_qid IS NOT NULL
        GROUP BY wikidata_qid HAVING COUNT(*) > 1`,
    )
    .all())
    .map((row) => row.wikidata_qid);

  if (!duplicates.length) return { flagged: 0, qids: [] };

  const mark = db.prepare(
    `UPDATE works SET catalogue_status = 'conflicted', updated_at = ${NOW}
      WHERE wikidata_qid = ? AND catalogue_status <> 'conflicted'`,
  );
  let flagged = 0;
  for (const qid of duplicates) flagged += (await mark.run(qid)).changes;
  return { flagged, qids: duplicates };
}

/**
 * The works caught by flagDuplicateQids, grouped by the Q-number they contend for.
 *
 * Carries each row's accession number because that is the evidence the decision
 * actually turns on: a Q-number's P217 inventory statement names exactly one
 * object, so comparing it against each claimant's accession settles which row is
 * the impostor. The one real case in the Met catalogue resolved that way — the
 * Q-number's inventory was 66.210a–c, which is Samuel Bernard's, not Robert
 * Fulton's.
 */
export async function duplicateQidGroups(db) {
  const rows = await db
    .prepare(
      `SELECT w.wikidata_qid AS qid, w.id, w.slug, w.title, w.artist_display,
              w.date_display, w.catalogue_status,
              (SELECT value FROM work_identifiers i
                WHERE i.work_id = w.id AND i.scheme LIKE '%accession' LIMIT 1) AS accession
         FROM works w
        WHERE w.wikidata_qid IN (
                SELECT wikidata_qid FROM works
                 WHERE wikidata_qid IS NOT NULL
                 GROUP BY wikidata_qid HAVING COUNT(*) > 1)
        ORDER BY w.wikidata_qid, w.id`,
    )
    .all();

  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.qid)) groups.set(row.qid, { qid: row.qid, works: [] });
    groups.get(row.qid).works.push(row);
  }
  return [...groups.values()];
}

/**
 * Settle a contested Q-number: one work keeps it, the others give it up.
 *
 * The losers are not deleted and not guessed at — they lose only the identifier
 * they could not both hold, and go back to `unreconciled` so the normal pipeline
 * can look for their real match. That keeps the §10.2 asymmetry intact: a missed
 * match is recoverable, a wrong one silently pools two objects' reviews.
 *
 * @returns {Promise<{qid: string, kept: number, detached: number[]}>}
 */
export async function resolveQidConflict(db, keepWorkId) {
  const keeper = await db
    .prepare("SELECT id, wikidata_qid FROM works WHERE id = ?")
    .get(keepWorkId);
  if (!keeper?.wikidata_qid) return { qid: null, kept: keepWorkId, detached: [] };

  const rivals = (await db
    .prepare("SELECT id FROM works WHERE wikidata_qid = ? AND id <> ?")
    .all(keeper.wikidata_qid, keepWorkId))
    .map((row) => row.id);

  const clear = db.prepare(
    `UPDATE works SET wikidata_qid = NULL, catalogue_status = 'unreconciled',
                      updated_at = ${NOW}
      WHERE id = ?`,
  );
  const dropIdentifier = db.prepare(
    "DELETE FROM work_identifiers WHERE work_id = ? AND scheme = 'wikidata'",
  );
  for (const id of rivals) {
    await clear.run(id);
    await dropIdentifier.run(id);
  }

  await db.prepare(
    `UPDATE works SET catalogue_status = 'matched', updated_at = ${NOW}
      WHERE id = ?`,
  ).run(keepWorkId);

  return { qid: keeper.wikidata_qid, kept: keepWorkId, detached: rivals };
}

/**
 * Every column that points at a work. `clash` names the columns that, with the
 * work, may hold only one row: where the work that stays already has that row,
 * the merged work's copy is dropped instead of moved. `open` narrows a clash to
 * rows matching it on both sides.
 *
 * tests/merge-works.test.mjs compares this list with the database's own foreign
 * keys, so a new table that points at works cannot be forgotten here.
 */
export const WORK_REFERENCES = [
  { table: "work_identifiers", column: "work_id", clash: ["scheme", "value"] },
  { table: "inclusions", column: "work_id", clash: ["exhibition_id"] },
  { table: "displays", column: "work_id", clash: ["venue_id"], open: "ended_on IS NULL" },
  { table: "sightings", column: "work_id" },
  { table: "list_items", column: "work_id", clash: ["list_id"] },
  { table: "watchlist", column: "work_id", clash: ["user_id"] },
  { table: "favourites", column: "work_id", clash: ["user_id"] },
  { table: "recognition_events", column: "top_work_id" },
  { table: "recognition_events", column: "chosen_work_id" },
  { table: "reconciliation_candidates", column: "work_id" },
  { table: "work_requests", column: "work_id" },
  { table: "work_artists", column: "work_id", clash: ["artist_id"] },
  { table: "work_redirects", column: "work_id" },
  { table: "patrons", column: "backdrop_work_id" },
];

/**
 * Two catalogue rows turned out to be one object: `fromId` goes, `intoId` stays
 * and receives everything that pointed at the other, and the old address leads
 * to it from then on. There is no undo, which is why only a person does this.
 *
 * Works with two different Q-numbers are refused: a Q-number names one object,
 * so one of the two is wrong and has to be settled first.
 *
 * @param {any} db
 * @param {number} fromId
 * @param {number} intoId
 * @returns {Promise<{from: {id: number, slug: string}, into: {id: number, slug: string}}>}
 */
export async function mergeWork(db, fromId, intoId) {
  if (fromId === intoId) throw new Error("a work cannot be merged into itself");
  return db.transaction(async (tx) => {
    const find = tx.prepare("SELECT id, slug, wikidata_qid FROM works WHERE id = ?");
    const from = await find.get(fromId);
    const into = await find.get(intoId);
    if (!from) throw new Error(`no work ${fromId}`);
    if (!into) throw new Error(`no work ${intoId}`);
    if (from.wikidata_qid && into.wikidata_qid && from.wikidata_qid !== into.wikidata_qid) {
      throw new Error(
        `${from.slug} is ${from.wikidata_qid} and ${into.slug} is ${into.wikidata_qid}: ` +
          "two Q-numbers are two objects. Settle which is right before merging.",
      );
    }

    // What the merged row knew about a hanging both rows described is kept.
    await tx
      .prepare(
        `UPDATE displays k
            SET sighting_count = k.sighting_count + d.sighting_count,
                last_seen_on = GREATEST(k.last_seen_on, d.last_seen_on)
           FROM displays d
          WHERE k.work_id = ? AND d.work_id = ? AND d.venue_id = k.venue_id
            AND k.ended_on IS NULL AND d.ended_on IS NULL`,
      )
      .run(intoId, fromId);

    // A person has said what the object is, so neither row is waiting to be checked.
    await tx.prepare("UPDATE work_requests SET status = 'added' WHERE work_id IN (?, ?)").run(fromId, intoId);

    for (const { table, column, clash, open } of WORK_REFERENCES) {
      if (clash) {
        const same = clash.map((name) => `d.${name} = k.${name}`).join(" AND ");
        const both = open ? ` AND d.${open} AND k.${open}` : "";
        await tx
          .prepare(`DELETE FROM ${table} d USING ${table} k WHERE d.${column} = ? AND k.${column} = ? AND ${same}${both}`)
          .run(fromId, intoId);
      }
      await tx.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`).run(intoId, fromId);
    }

    // Someone who had both rows in their four now has three: close the gap.
    await tx
      .prepare(
        `UPDATE favourites f SET position = r.n
           FROM (SELECT user_id, work_id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY position) AS n
                   FROM favourites
                  WHERE user_id IN (SELECT user_id FROM favourites WHERE work_id = ?)) r
          WHERE f.user_id = r.user_id AND f.work_id = r.work_id AND f.position <> r.n`,
      )
      .run(intoId);
    await tx
      .prepare(
        `UPDATE artists SET work_count = (SELECT COUNT(*) FROM work_artists wa WHERE wa.artist_id = artists.id)
          WHERE id IN (SELECT artist_id FROM work_artists WHERE work_id = ?)`,
      )
      .run(intoId);

    await tx
      .prepare(`UPDATE works SET wikidata_qid = COALESCE(wikidata_qid, ?), updated_at = ${NOW} WHERE id = ?`)
      .run(from.wikidata_qid, intoId);
    await tx
      .prepare(
        `INSERT INTO work_redirects (slug, old_id, work_id) VALUES (?, ?, ?)
         ON CONFLICT (slug) DO UPDATE SET old_id = excluded.old_id, work_id = excluded.work_id`,
      )
      .run(from.slug, fromId, intoId);
    await tx.prepare("DELETE FROM works WHERE id = ?").run(fromId);

    return { from: { id: from.id, slug: from.slug }, into: { id: into.id, slug: into.slug } };
  });
}

/**
 * The other way to settle a contested Q-number: its claimants are the same
 * object catalogued more than once, so they become the one work that is kept.
 *
 * @param {any} db
 * @param {number} keepWorkId
 * @returns {Promise<{kept: number, merged: number[]}>}
 */
export async function mergeQidClaimants(db, keepWorkId) {
  const keeper = await db.prepare("SELECT wikidata_qid FROM works WHERE id = ?").get(keepWorkId);
  if (!keeper?.wikidata_qid) return { kept: keepWorkId, merged: [] };

  const rivals = (
    await db.prepare("SELECT id FROM works WHERE wikidata_qid = ? AND id <> ?").all(keeper.wikidata_qid, keepWorkId)
  ).map((row) => row.id);
  for (const id of rivals) await mergeWork(db, id, keepWorkId);
  // Nobody else claims it now, so this only marks the keeper as matched.
  await resolveQidConflict(db, keepWorkId);
  return { kept: keepWorkId, merged: rivals };
}

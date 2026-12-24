import test from "node:test";
import assert from "node:assert/strict";
import {
  duplicateQidGroups,
  mergeQidClaimants,
  mergeWork,
  WORK_REFERENCES,
} from "../src/lib/domain/reconciliation.mjs";
import { CURRENT_WORK_ID, createSighting } from "../src/lib/domain/sighting-store.mjs";
import { addUser, addVenue, addWork, testDb } from "./helpers.mjs";

const rows = (db, sql, ...params) => db.prepare(sql).all(...params);
const one = async (db, sql, ...params) => (await db.prepare(sql).get(...params)) ?? null;

test("the merge knows every column that points at a work", async () => {
  const db = await testDb();
  const pointing = (
    await rows(
      db,
      `SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
         FROM pg_constraint c
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
        WHERE c.contype = 'f' AND c.confrelid = 'works'::regclass`,
    )
  ).map((row) => `${row.tbl}.${row.col}`);

  assert.deepEqual(
    pointing.sort(),
    WORK_REFERENCES.map((reference) => `${reference.table}.${reference.column}`).sort(),
    "a column points at works that mergeWork does not move, so a merge would delete or orphan its rows: " +
      "add it to WORK_REFERENCES in src/lib/domain/reconciliation.mjs",
  );
  await db.close();
});

/** Two catalogue rows for one painting, each with rows in every table that can point at a work. */
async function twoRowsForOnePainting() {
  const db = await testDb();
  const ada = await addUser(db, "ada");
  const ben = await addUser(db, "ben");
  const met = await addVenue(db, "met");
  const loan = await addVenue(db, "loan");
  const keep = await addWork(db, "the-harvesters", { qid: "Q1", accession: "19.164", venueId: met });
  const gone = await addWork(db, "harvesters-copy", { qid: "Q1", accession: "L.2024.1", venueId: met });
  const other = await addWork(db, "other");

  await db.prepare("INSERT INTO work_identifiers (work_id, scheme, value) VALUES (?, 'wikidata', 'Q1'), (?, 'wikidata', 'Q1')").run(keep, gone);

  const show = (
    await one(db, "INSERT INTO exhibitions (slug, venue_id, title) VALUES ('bruegel', ?, 'Bruegel') RETURNING id", met)
  ).id;
  const tour = (
    await one(db, "INSERT INTO exhibitions (slug, venue_id, title) VALUES ('tour', ?, 'Tour') RETURNING id", loan)
  ).id;
  await db.prepare("INSERT INTO inclusions (exhibition_id, work_id) VALUES (?,?), (?,?), (?,?)").run(show, keep, show, gone, tour, gone);

  await db
    .prepare(
      `INSERT INTO displays (work_id, venue_id, ended_on, sighting_count, last_seen_on) VALUES
         (?, ?, NULL, 2, '2026-03-01'), (?, ?, NULL, 3, '2026-06-01'), (?, ?, '2025-01-01', 1, '2024-12-01')`,
    )
    .run(keep, met, gone, met, gone, loan);

  await db
    .prepare("INSERT INTO sightings (user_id, work_id, seen_on) VALUES (?,?,'2026-05-01'), (?,?,'2026-05-02'), (?,?,'2026-05-03')")
    .run(ada, keep, ada, gone, ben, gone);

  const both = (await one(db, "INSERT INTO lists (user_id, slug, title) VALUES (?, 'both', 'Both') RETURNING id", ada)).id;
  const single = (await one(db, "INSERT INTO lists (user_id, slug, title) VALUES (?, 'single', 'Single') RETURNING id", ben)).id;
  await db.prepare("INSERT INTO list_items (list_id, work_id, position) VALUES (?,?,1), (?,?,2), (?,?,1)").run(both, keep, both, gone, single, gone);

  await db.prepare("INSERT INTO watchlist (user_id, work_id) VALUES (?,?), (?,?), (?,?)").run(ada, keep, ada, gone, ben, gone);
  await db
    .prepare("INSERT INTO favourites (user_id, work_id, position) VALUES (?,?,1), (?,?,2), (?,?,3), (?,?,1)")
    .run(ada, gone, ada, keep, ada, other, ben, gone);

  await db.prepare("INSERT INTO recognition_events (top_work_id, chosen_work_id, chosen_rank) VALUES (?,?,1)").run(gone, gone);
  await db.prepare("INSERT INTO reconciliation_candidates (work_id, qid, score, method) VALUES (?, 'Q9', 0.8, 'title_artist')").run(gone);
  await db.prepare("INSERT INTO work_requests (title, status, work_id) VALUES ('The Harvesters', 'added', ?)").run(gone);

  const bruegel = (
    await one(db, "INSERT INTO artists (slug, display_name, work_count) VALUES ('bruegel', 'Pieter Bruegel', 2) RETURNING id")
  ).id;
  const workshop = (
    await one(db, "INSERT INTO artists (slug, display_name, work_count) VALUES ('workshop', 'Workshop', 1) RETURNING id")
  ).id;
  await db.prepare("INSERT INTO work_artists (work_id, artist_id) VALUES (?,?), (?,?), (?,?)").run(keep, bruegel, gone, bruegel, gone, workshop);

  await db.prepare("INSERT INTO work_redirects (slug, old_id, work_id) VALUES ('an-older-address', 4000, ?)").run(gone);

  return { db, ada, ben, met, loan, keep, gone, other, show, tour, both, single, bruegel, workshop };
}

test("merging a duplicate moves everything it had to the work that stays, and nothing is counted twice", async () => {
  const world = await twoRowsForOnePainting();
  const { db, ada, ben, met, loan, keep, gone, other } = world;

  await mergeWork(db, gone, keep);

  assert.equal(await one(db, "SELECT 1 AS found FROM works WHERE id = ?", gone), null);
  for (const { table, column } of WORK_REFERENCES) {
    const left = await one(db, `SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`, gone);
    assert.equal(left.n, 0, `${table}.${column} still points at the merged work`);
  }

  assert.deepEqual(
    (await rows(db, "SELECT scheme, value FROM work_identifiers WHERE work_id = ? ORDER BY scheme, value", keep)).map(
      (row) => `${row.scheme}:${row.value}`,
    ),
    ["met_accession:19.164", "met_accession:L.2024.1", "wikidata:Q1"],
  );
  assert.deepEqual(
    (await rows(db, "SELECT exhibition_id FROM inclusions WHERE work_id = ? ORDER BY 1", keep)).map((row) => row.exhibition_id),
    [world.show, world.tour],
  );
  assert.deepEqual(
    await rows(db, "SELECT venue_id, ended_on, sighting_count, last_seen_on FROM displays WHERE work_id = ? ORDER BY venue_id", keep),
    [
      { venue_id: met, ended_on: null, sighting_count: 5, last_seen_on: "2026-06-01" },
      { venue_id: loan, ended_on: "2025-01-01", sighting_count: 1, last_seen_on: "2024-12-01" },
    ],
  );
  assert.deepEqual(
    (await rows(db, "SELECT user_id FROM sightings WHERE work_id = ? ORDER BY seen_on", keep)).map((row) => row.user_id),
    [ada, ada, ben],
  );
  assert.deepEqual(
    (await rows(db, "SELECT list_id FROM list_items WHERE work_id = ? ORDER BY 1", keep)).map((row) => row.list_id),
    [world.both, world.single],
  );
  assert.deepEqual(
    (await rows(db, "SELECT user_id FROM watchlist WHERE work_id = ? ORDER BY 1", keep)).map((row) => row.user_id),
    [ada, ben],
  );
  // Ada had both rows in her four: one is left, and the grid has no hole.
  assert.deepEqual(await rows(db, "SELECT user_id, work_id, position FROM favourites ORDER BY user_id, position"), [
    { user_id: ada, work_id: keep, position: 1 },
    { user_id: ada, work_id: other, position: 2 },
    { user_id: ben, work_id: keep, position: 1 },
  ]);
  assert.deepEqual(await one(db, "SELECT top_work_id, chosen_work_id FROM recognition_events"), {
    top_work_id: keep,
    chosen_work_id: keep,
  });
  assert.equal((await one(db, "SELECT work_id FROM reconciliation_candidates")).work_id, keep);
  assert.equal((await one(db, "SELECT work_id FROM work_requests")).work_id, keep);
  assert.deepEqual(
    await rows(
      db,
      `SELECT a.slug, a.work_count, (SELECT COUNT(*) FROM work_artists wa WHERE wa.artist_id = a.id) AS linked
         FROM artists a ORDER BY a.slug`,
    ),
    [
      { slug: "bruegel", work_count: 1, linked: 1 },
      { slug: "workshop", work_count: 1, linked: 1 },
    ],
  );
  assert.deepEqual(await rows(db, "SELECT slug, old_id, work_id FROM work_redirects ORDER BY slug"), [
    { slug: "an-older-address", old_id: 4000, work_id: keep },
    { slug: "harvesters-copy", old_id: gone, work_id: keep },
  ]);
  await db.close();
});

test("a merge that cannot be right is refused and changes nothing", async () => {
  const db = await testDb();
  const a = await addWork(db, "a", { qid: "Q1" });
  const b = await addWork(db, "b", { qid: "Q2" });

  await assert.rejects(mergeWork(db, a, a), /into itself/);
  await assert.rejects(mergeWork(db, a, 999), /no work 999/);
  await assert.rejects(mergeWork(db, 999, a), /no work 999/);
  // Two Q-numbers are two objects: that is what a Q-number says.
  await assert.rejects(mergeWork(db, a, b), /Q1.*Q2|Q2.*Q1/);
  assert.equal((await one(db, "SELECT COUNT(*) AS n FROM works")).n, 2);
  assert.equal((await one(db, "SELECT COUNT(*) AS n FROM work_redirects")).n, 0);
  await db.close();
});

test("a merge that fails part way leaves both works as they were", async () => {
  const { db, keep, gone } = await twoRowsForOnePainting();
  // The last step before the row goes is made to fail.
  await db.exec("ALTER TABLE work_redirects ADD CONSTRAINT never CHECK (slug <> 'harvesters-copy')");

  await assert.rejects(mergeWork(db, gone, keep));

  assert.equal((await one(db, "SELECT COUNT(*) AS n FROM sightings WHERE work_id = ?", gone)).n, 2);
  assert.equal((await one(db, "SELECT COUNT(*) AS n FROM sightings WHERE work_id = ?", keep)).n, 1);
  await db.close();
});

test("a work without a Q-number takes the one its duplicate had", async () => {
  const db = await testDb();
  const keep = await addWork(db, "keep");
  const gone = await addWork(db, "gone", { qid: "Q7", status: "matched" });

  await mergeWork(db, gone, keep);

  assert.equal((await one(db, "SELECT wikidata_qid FROM works WHERE id = ?", keep)).wikidata_qid, "Q7");
  await db.close();
});

test("merging the claimants of a contested Q-number leaves one matched work and an empty queue", async () => {
  const db = await testDb();
  const keep = await addWork(db, "keep", { qid: "Q5", status: "conflicted" });
  await addWork(db, "second", { qid: "Q5", status: "conflicted" });
  await addWork(db, "third", { qid: "Q5", status: "conflicted" });
  const bystander = await addWork(db, "bystander", { qid: "Q6", status: "matched" });

  const result = await mergeQidClaimants(db, keep);

  assert.equal(result.merged.length, 2);
  assert.deepEqual(await rows(db, "SELECT id, catalogue_status FROM works ORDER BY id"), [
    { id: keep, catalogue_status: "matched" },
    { id: bystander, catalogue_status: "matched" },
  ]);
  assert.deepEqual(await duplicateQidGroups(db), []);
  assert.deepEqual(
    (await rows(db, "SELECT slug FROM work_redirects WHERE work_id = ? ORDER BY slug", keep)).map((row) => row.slug),
    ["second", "third"],
  );
  await db.close();
});

test("a sighting sent for a record that has since been merged lands on the work that stayed", async () => {
  const db = await testDb();
  const ada = await addUser(db, "ada");
  const met = await addVenue(db, "met");
  const keep = await addWork(db, "keep");
  const gone = await addWork(db, "gone");
  await mergeWork(db, gone, keep);

  // A phone that was offline through the merge still holds the old id.
  const sighting = await createSighting(db, {
    clientUuid: "queued-before-the-merge",
    userId: ada,
    workId: gone,
    venueId: met,
    seenOn: "2026-07-01",
  });

  assert.equal(sighting.work_id, keep);
  assert.deepEqual(await rows(db, "SELECT work_id, venue_id FROM displays"), [{ work_id: keep, venue_id: met }]);
  await db.close();
});

test("an id is read as the work it names now: itself, the work it was merged into, or nothing", async () => {
  const db = await testDb();
  const keep = await addWork(db, "keep");
  const gone = await addWork(db, "gone");
  await mergeWork(db, gone, keep);

  const current = (id) => one(db, `SELECT ${CURRENT_WORK_ID} AS id`, id);
  assert.deepEqual(await current(gone), { id: keep });
  assert.deepEqual(await current(keep), { id: keep });
  assert.deepEqual(await current(null), { id: null });
  await db.close();
});

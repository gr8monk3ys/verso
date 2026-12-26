/**
 * Writing a Sighting.
 *
 * The single most important write in the system, so it lives here in plain JS
 * where the test suite can drive it against an in-memory database without a
 * bundler or a running server. The TypeScript layer in sightings.ts is a thin
 * typed wrapper over these functions.
 *
 * Every function takes an open database handle (the async Postgres adapter) and
 * is itself async.
 */

import { isRealTime } from "./dates.mjs";
import { assertDisplay } from "./display.mjs";
import { pruneUnseenFavourites } from "./favourites-store.mjs";
import { screenVolume } from "./screening.mjs";
import { maskWords } from "../masked-words.mjs";

/** Postgres equivalent of SQLite's datetime('now') — UTC, 'YYYY-MM-DD HH:MM:SS'. */
const NOW = "to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')";

/** A review as it is kept: nothing typed is null, and slurs are starred out. */
export const keptReview = (review) => maskWords(review).trim() || null;

/** Tags are lowercase, hyphenated, and short. `Close Looking` → `close-looking`. */
export function normalizeTag(tag) {
  return String(tag ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 32);
}

export async function setTags(db, sightingId, tags) {
  await db.prepare("DELETE FROM sighting_tags WHERE sighting_id = ?").run(sightingId);
  const insert = db.prepare(
    "INSERT INTO sighting_tags (sighting_id, tag) VALUES (?, ?) ON CONFLICT DO NOTHING",
  );
  const seen = new Set();
  for (const raw of tags ?? []) {
    const tag = normalizeTag(maskWords(raw));
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    await insert.run(sightingId, tag);
  }
}

/**
 * Create a Sighting, or replay one.
 *
 * Idempotent on client_uuid, because the offline queue (§9.1) retries blind
 * after a dropped connection and a duplicated diary entry is worse than a lost
 * one. A replay may still carry a rating or review added on the device after
 * the first copy synced — the capture screen offers a rating seconds after
 * logging — so late values are applied and nulls never erase what is there.
 *
 * Idempotency is scoped to the owner, and that scope is load-bearing. client_uuid
 * is minted on the device, so it reaches /api/sightings as attacker-controlled
 * input: matched on the uuid alone, a signed-in user who supplied someone else's
 * uuid would rewrite that person's rating, review and tags and be handed their
 * row back. A uuid is only ever a replay of *your* own capture.
 *
 * The schema now agrees — UNIQUE(user_id, client_uuid), not a global UNIQUE —
 * so someone else holding "your" uuid is not this function's business at all.
 * The earlier code-level refusal is gone with the global constraint that forced
 * it: refusing meant a stranger's insert became a fact about yours, which let
 * anyone who learned a queued uuid pre-insert it and block that sync forever.
 *
 * Undefined when the work is not one this member may log (workFor).
 */
/**
 * The id a work answers to now, as an SQL value taking one parameter: its own,
 * or the id of the work it was merged into. A phone that was offline through a
 * merge still sends the old id, and the record it named is gone.
 */
export const CURRENT_WORK_ID = `(SELECT COALESCE(r.work_id, v.id)
    FROM (VALUES (?::integer)) v(id) LEFT JOIN work_redirects r ON r.old_id = v.id)`;

/**
 * True for a work a member added that staff have not taken into the catalogue
 * (missing-works.mjs), given the column that holds the work's id. Only the
 * member who added it is shown it, so any query that lists works for other
 * people leaves these out.
 */
export const UNLISTED = (workId) =>
  `EXISTS (SELECT 1 FROM work_requests mw WHERE mw.work_id = ${workId} AND mw.status <> 'added')`;

/**
 * The work a member may put in their diary, a list or their watchlist, given
 * the id they sent: the id it answers to now, or undefined when there is no
 * such work or it is one another member added that staff have not taken in. An
 * id or an address arrives from a form or a file, and guessing one must not
 * show whose bronze it is. Every write that attaches a work to a member asks here.
 *
 * @param {any} db @param {number} userId @param {number} workId
 * @returns {Promise<number | undefined>}
 */
export async function workFor(db, userId, workId) {
  if (!Number.isInteger(workId)) return undefined;
  const row = await db
    .prepare(
      `SELECT w.id FROM works w
        WHERE w.id = ${CURRENT_WORK_ID}
          AND (NOT ${UNLISTED("w.id")}
               OR EXISTS (SELECT 1 FROM work_requests o WHERE o.work_id = w.id AND o.user_id = ?))`,
    )
    .get(workId, userId);
  return row?.id;
}

const screenReview = (db, sighting) =>
  screenVolume(db, {
    userId: sighting.user_id,
    subjectType: "sighting",
    subjectId: sighting.id,
    text: sighting.review,
  });

export async function createSighting(db, input) {
  if (input.clientUuid) {
    const existing = await db
      .prepare("SELECT * FROM sightings WHERE client_uuid = ? AND user_id = ?")
      .get(input.clientUuid, input.userId);
    if (existing) {
      const rating = input.rating ?? existing.rating;
      const review = keptReview(input.review) || existing.review;
      if (rating !== existing.rating || review !== existing.review) {
        await db
          .prepare(`UPDATE sightings SET rating = ?, review = ?, updated_at = ${NOW} WHERE id = ?`)
          .run(rating, review, existing.id);
        if (input.tags?.length) await setTags(db, existing.id, input.tags);
        const replayed = await db.prepare("SELECT * FROM sightings WHERE id = ?").get(existing.id);
        if (review !== existing.review) await screenReview(db, replayed);
        return replayed;
      }
      return existing;
    }
  }

  const workId = await workFor(db, input.userId, input.workId);
  if (workId === undefined) return undefined;
  const seenOn = input.seenOn ?? null;
  const precision = input.datePrecision ?? (seenOn ? "day" : "unknown");
  const encounter = input.encounter ?? "original";

  const created = await db
    .prepare(
      `INSERT INTO sightings (client_uuid, user_id, work_id, venue_id, exhibition_id,
                              seen_on, date_precision, rating, review, private_note,
                              photo_path, source, encounter, is_private)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    )
    .get(
      input.clientUuid ?? null,
      input.userId,
      workId,
      input.venueId ?? null,
      input.exhibitionId ?? null,
      seenOn,
      precision,
      input.rating ?? null,
      keptReview(input.review),
      (input.privateNote ?? "").trim() || null,
      input.photoPath ?? null,
      input.source ?? "search",
      encounter,
      input.isPrivate ? 1 : 0,
    );

  const id = created.id;
  await setTags(db, id, input.tags ?? []);

  const sighting = await db.prepare("SELECT * FROM sightings WHERE id = ?").get(id);
  await screenReview(db, sighting);
  await recordWhereSeen(db, sighting);
  return sighting;
}

/**
 * A sighting of the original is evidence about where the work is, and watchers
 * hear when it puts the work on display. A sighting of a reproduction is
 * evidence about nothing (R2).
 */
async function recordWhereSeen(db, sighting) {
  if (sighting.encounter !== "original" || !sighting.venue_id || !sighting.seen_on) return;
  const hadOpenDisplay = Boolean(
    await db
      .prepare("SELECT 1 FROM displays WHERE work_id = ? AND venue_id = ? AND ended_on IS NULL")
      .get(sighting.work_id, sighting.venue_id),
  );
  await assertDisplay(db, {
    workId: sighting.work_id,
    venueId: sighting.venue_id,
    seenOn: sighting.seen_on,
    exhibitionId: sighting.exhibition_id,
  });
  if (!hadOpenDisplay) {
    await notifyWatchers(db, sighting.work_id, sighting.venue_id, sighting.user_id);
  }
}

/**
 * Put a sighting on another work: capture is one tap, so the work itself can
 * be the mistake. Everything written on the sighting stays. It becomes
 * evidence of where the new work hangs, exactly as if it had been logged
 * there; the exhibition is kept only if the new work is in it; and a favourite
 * of the old work goes if this was the owner's last sighting of it.
 * shortcut: the old work's display keeps the count this sighting gave it, as it does when a sighting is deleted; rebuildDisplaysFromSightings recounts.
 *
 * @param {any} db
 * @param {number} id the sighting
 * @param {number} userId its owner
 * @param {number} toWorkId
 * @returns {Promise<any | undefined>} the sighting, or undefined when it is not
 *   theirs or there is no such work
 */
export async function changeSightingWork(db, id, userId, toWorkId) {
  return db.transaction(async (tx) => {
    const sighting = await tx
      .prepare("SELECT * FROM sightings WHERE id = ? AND user_id = ?")
      .get(id, userId);
    const workId = await workFor(tx, userId, toWorkId);
    if (!sighting || workId === undefined) return undefined;
    if (workId === sighting.work_id) return sighting;

    await tx
      .prepare(
        `UPDATE sightings
            SET work_id = ?,
                exhibition_id = (SELECT i.exhibition_id FROM inclusions i
                                  WHERE i.exhibition_id = sightings.exhibition_id AND i.work_id = ?),
                updated_at = ${NOW}
          WHERE id = ?`,
      )
      .run(workId, workId, id);
    const moved = await tx.prepare("SELECT * FROM sightings WHERE id = ?").get(id);
    await recordWhereSeen(tx, moved);
    await pruneUnseenFavourites(tx, userId);
    return moved;
  });
}

/**
 * What anyone other than the owner may see of a sighting: nothing when it or
 * its owner's diary is private or the work is one staff have not checked, no review text when the owner keeps the review
 * to themselves or staff upheld a report on it, and never the private note.
 * The staff decision is read from the report and not from review_public,
 * because review_public is the owner's own switch and they can turn it back on. Read other people's
 * sightings with `FROM ${PUBLIC_SIGHTINGS} s` and not from the table, so none
 * of those rules can be forgotten one query at a time.
 */
export const PUBLIC_SIGHTINGS = `(
  SELECT ps.id, ps.client_uuid, ps.user_id, ps.work_id, ps.venue_id, ps.exhibition_id,
         ps.seen_on, ps.date_precision, ps.rating,
         CASE WHEN ps.review_public = 1 AND NOT EXISTS (
                SELECT 1 FROM reports pr
                 WHERE pr.subject_type = 'sighting' AND pr.subject_id = ps.id
                   AND pr.status = 'actioned')
              THEN ps.review END AS review,
         ps.review_public, NULL::text AS private_note, ps.photo_path, ps.source,
         ps.encounter, ps.is_private, ps.created_at, ps.updated_at
    FROM sightings ps JOIN users pu ON pu.id = ps.user_id
   WHERE ps.is_private = 0 AND pu.is_private = 0 AND NOT ${UNLISTED("ps.work_id")})`;

/**
 * Leaves out anyone the viewer has blocked or who has blocked the viewer, given
 * the column that holds the other person's id. Binds the viewer twice; a
 * signed-out viewer (null) has blocked nobody.
 */
export const notBlocked = (owner) => `NOT EXISTS (
  SELECT 1 FROM blocks b
   WHERE (b.blocker_id = ? AND b.blocked_id = ${owner})
      OR (b.blocked_id = ? AND b.blocker_id = ${owner}))`;

/**
 * Whether this person may see the sighting at all: its owner always, anyone
 * else only when it is public and no block stands between them and the owner.
 *
 * @param {any} db
 * @param {number | null} viewerId null when signed out
 * @param {number} sightingId
 * @returns {Promise<boolean>}
 */
export async function canSeeSighting(db, viewerId, sightingId) {
  const row = await db
    .prepare(
      `SELECT 1 FROM sightings s
        WHERE s.id = ?
          AND (s.user_id = ?
               OR (EXISTS (SELECT 1 FROM ${PUBLIC_SIGHTINGS} p WHERE p.id = s.id)
                   AND NOT EXISTS (
                     SELECT 1 FROM blocks b
                      WHERE (b.blocker_id = ? AND b.blocked_id = s.user_id)
                         OR (b.blocked_id = ? AND b.blocker_id = s.user_id))))`,
    )
    .get(sightingId, viewerId, viewerId, viewerId);
  return Boolean(row);
}

/**
 * Build an update patch from a form, taking only the fields the form posted.
 *
 * Several different forms feed the same update: a full edit form posts every
 * field, the queue's RateRow posts only a rating and sometimes a review. A
 * field the form never rendered must arrive as undefined — no opinion — never
 * as its empty value, or saving a star rating from the queue would flip a
 * private sighting public and erase its private note.
 *
 * Checkbox caveat: an unchecked checkbox is absent from the form data,
 * indistinguishable from a form that never rendered it. Any form that offers
 * the is_private toggle through this parser must always post the field (a
 * hidden input the checkbox overrides); RateRow, the only caller today, does
 * not offer it.
 */
export function sightingPatchFromForm(formData) {
  const text = (name) => {
    const value = String(formData.get(name) ?? "").trim();
    return value === "" ? null : value;
  };

  const patch = {};
  if (formData.has("rating")) {
    const raw = text("rating");
    patch.rating = raw == null ? null : Number(raw);
  }
  if (formData.has("review")) patch.review = text("review");
  if (formData.has("private_note")) patch.privateNote = text("private_note");
  if (formData.has("seen_on")) patch.seenOn = text("seen_on");
  if (formData.has("tags")) {
    patch.tags = String(formData.get("tags") ?? "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
  }
  if (formData.has("is_private")) patch.isPrivate = formData.get("is_private") === "on";
  return patch;
}

/**
 * Update a sighting the caller owns. Fields left undefined in the patch keep
 * their stored value — that contract is what sightingPatchFromForm leans on.
 */
export async function updateSighting(db, id, userId, patch) {
  const existing = await db
    .prepare("SELECT * FROM sightings WHERE id = ? AND user_id = ?")
    .get(id, userId);
  if (!existing) return undefined;
  // A day that is not in the calendar keeps the stored one. A date field cannot
  // send one, only a hand-made request, and every feed casts this column.
  const realDay = patch.seenOn == null || (patch.seenOn.length === 10 && isRealTime(patch.seenOn));

  await db
    .prepare(
      `UPDATE sightings
          SET rating = ?, review = ?, private_note = ?, seen_on = ?, date_precision = ?,
              is_private = ?, updated_at = ${NOW}
        WHERE id = ? AND user_id = ?`,
    )
    .run(
      patch.rating === undefined ? existing.rating : patch.rating,
      patch.review === undefined ? existing.review : keptReview(patch.review),
      patch.privateNote === undefined
        ? existing.private_note
        : (patch.privateNote ?? "").trim() || null,
      patch.seenOn === undefined || !realDay ? existing.seen_on : patch.seenOn,
      patch.datePrecision ?? existing.date_precision,
      patch.isPrivate === undefined ? existing.is_private : patch.isPrivate ? 1 : 0,
      id,
      userId,
    );
  if (patch.tags) await setTags(db, id, patch.tags);
  const updated = await db.prepare("SELECT * FROM sightings WHERE id = ?").get(id);
  if (updated.review !== existing.review) await screenReview(db, updated);
  return updated;
}

/**
 * "A work on your watchlist has gone on display near you."
 *
 * Near you is the launch city, not a radius: the point of §4's single-city bet
 * is that everyone in the graph shares a catalogue.
 */
export async function notifyWatchers(db, workId, venueId, actorId) {
  const work = await db.prepare("SELECT title, slug FROM works WHERE id = ?").get(workId);
  const venue = await db.prepare("SELECT name, city FROM venues WHERE id = ?").get(venueId);
  if (!work || !venue) return 0;

  const watchers = await db
    .prepare(
      `SELECT w.user_id FROM watchlist w
         JOIN users u ON u.id = w.user_id
        WHERE w.work_id = ? AND u.id <> ?
          AND (u.home_city IS NULL OR u.home_city = ?)`,
    )
    .all(workId, actorId, venue.city);

  const insert = db.prepare(
    `INSERT INTO notifications (user_id, kind, body, href)
     VALUES (?, 'watchlist_on_display', ?, ?)`,
  );
  for (const watcher of watchers) {
    await insert.run(
      watcher.user_id,
      `${work.title} is on display at ${venue.name}.`,
      `/work/${work.slug}`,
    );
  }
  return watchers.length;
}

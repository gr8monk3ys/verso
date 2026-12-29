/**
 * Blocking and reporting.
 *
 * A product with public reviews and comments cannot ship without these. Not
 * because most people misbehave, but because the few who do are the reason
 * everyone else stops writing — and the review corpus is the only durable
 * asset here (§12).
 *
 * Two principles:
 *
 *  1. Blocking is silent and asymmetric. The blocker stops seeing the blocked
 *     anywhere; the blocked loses the ability to reach the blocker; neither is
 *     notified. Telling someone they've been blocked is how blocking turns
 *     into an argument.
 *  2. Reporting is not moderation. A report is a queue item for a person at
 *     /internal/moderation. Nothing is auto-hidden on report count, because
 *     brigading a review you disagree with would otherwise be a one-click
 *     delete button (R7's gaming problem in a different coat).
 */

export { REPORT_REASONS } from "../report-reasons.mjs";

const SUBJECT_TYPES = new Set(["sighting", "comment", "user", "work"]);

/** Postgres equivalent of SQLite's datetime('now') — UTC, 'YYYY-MM-DD HH:MM:SS'. */
const NOW = "to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')";

/** @param {any} db @param {number} blockerId @param {number} blockedId */
export async function block(db, blockerId, blockedId) {
  if (blockerId === blockedId) return false;
  await db.prepare(
    "INSERT INTO blocks (blocker_id, blocked_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
  ).run(blockerId, blockedId);
  // A block implies neither of you wants the other's activity: drop the follow
  // edges in both directions rather than leaving a feed subscription behind.
  await db.prepare(
    `DELETE FROM follows
      WHERE (follower_id = ? AND followee_id = ?)
         OR (follower_id = ? AND followee_id = ?)`,
  ).run(blockerId, blockedId, blockedId, blockerId);
  return true;
}

export async function unblock(db, blockerId, blockedId) {
  await db.prepare("DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?").run(
    blockerId,
    blockedId,
  );
}

/** True if either has blocked the other — visibility is mutual, blocking isn't. */
export async function isBlockedEitherWay(db, a, b) {
  return Boolean(
    await db
      .prepare(
        `SELECT 1 FROM blocks
          WHERE (blocker_id = ? AND blocked_id = ?)
             OR (blocker_id = ? AND blocked_id = ?)
          LIMIT 1`,
      )
      .get(a, b, b, a),
  );
}

/**
 * Whether this person did the blocking. What a page may tell them, and the only
 * thing: showing "Unblock" to the one who was blocked would tell them.
 */
export async function hasBlocked(db, blockerId, blockedId) {
  return Boolean(
    await db.prepare("SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?").get(blockerId, blockedId),
  );
}

/** @returns {Promise<number[]>} ids this viewer must not see, in either direction. */
export async function hiddenUserIds(db, viewerId) {
  if (!viewerId) return [];
  const rows = await db
    .prepare(
      `SELECT blocked_id AS id FROM blocks WHERE blocker_id = ?
       UNION
       SELECT blocker_id AS id FROM blocks WHERE blocked_id = ?`,
    )
    .all(viewerId, viewerId);
  return rows.map((row) => row.id);
}

export async function blockedByUser(db, blockerId) {
  return await db
    .prepare(
      `SELECT u.id, u.handle, u.display_name, b.created_at
         FROM blocks b JOIN users u ON u.id = b.blocked_id
        WHERE b.blocker_id = ? ORDER BY b.created_at DESC`,
    )
    .all(blockerId);
}

/**
 * File a report. One per reporter per subject — reporting the same review
 * twelve times is one complaint, not twelve, and the UNIQUE constraint says so.
 */
export async function report(db, { reporterId, subjectType, subjectId, reason, note = "" }) {
  if (!SUBJECT_TYPES.has(subjectType)) throw new Error(`bad subject type: ${subjectType}`);
  await db.prepare(
    `INSERT INTO reports (reporter_id, subject_type, subject_id, reason, note)
     VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING`,
  ).run(reporterId, subjectType, subjectId, reason, String(note).slice(0, 2000));
}

/**
 * Reports waiting for staff, oldest first. One whose subject has since been
 * deleted is left out: there is nothing left to hide, so nothing to decide.
 */
export async function openReports(db) {
  return db
    .prepare(
      `SELECT * FROM (
         SELECT r.*, u.handle AS reporter_handle,
                CASE r.subject_type
                  WHEN 'sighting' THEN (SELECT w.title FROM sightings s JOIN works w ON w.id = s.work_id WHERE s.id = r.subject_id)
                  WHEN 'comment'  THEN (SELECT c.body FROM comments c WHERE c.id = r.subject_id)
                  WHEN 'user'     THEN (SELECT h.handle FROM users h WHERE h.id = r.subject_id)
                  WHEN 'work'     THEN (SELECT w.title FROM works w WHERE w.id = r.subject_id)
                END AS subject_summary,
                CASE r.subject_type
                  WHEN 'sighting' THEN (SELECT o.handle FROM sightings s JOIN users o ON o.id = s.user_id WHERE s.id = r.subject_id)
                  WHEN 'comment'  THEN (SELECT o.handle FROM comments c JOIN users o ON o.id = c.user_id WHERE c.id = r.subject_id)
                END AS subject_owner
           FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
          WHERE r.status = 'open'
       ) q
       WHERE q.subject_summary IS NOT NULL
       ORDER BY q.created_at, q.id`,
    )
    .all();
}

/** Replies staff have not removed. Read other people's replies with `FROM ${VISIBLE_COMMENTS} c`. */
export const VISIBLE_COMMENTS = "(SELECT * FROM comments WHERE removed_at IS NULL)";

/**
 * A review or reply as staff decisions see it: whose it is, the sighting it
 * sits on, how to name it to its owner, and whether staff have it hidden now.
 * A review is hidden by an upheld report and not by a column of its own, so
 * the owner's own switch (review_public) stays theirs through a hide and back.
 */
async function subject(db, subjectType, subjectId) {
  if (subjectType === "sighting") {
    return db
      .prepare(
        `SELECT s.user_id, s.id AS sighting_id, 'review of ' || w.title AS name,
                EXISTS (SELECT 1 FROM reports r
                         WHERE r.subject_type = 'sighting' AND r.subject_id = s.id
                           AND r.status = 'actioned') AS hidden
           FROM sightings s JOIN works w ON w.id = s.work_id WHERE s.id = ?`,
      )
      .get(subjectId);
  }
  if (subjectType === "comment") {
    return db
      .prepare(
        `SELECT user_id, sighting_id, 'reply' AS name, removed_at IS NOT NULL AS hidden
           FROM comments WHERE id = ?`,
      )
      .get(subjectId);
  }
  return undefined;
}

const tell = (db, found, body) =>
  db
    .prepare("INSERT INTO notifications (user_id, kind, body, href) VALUES (?, 'moderation', ?, ?)")
    .run(found.user_id, body, `/sighting/${found.sighting_id}`);

/** Whether staff have this sighting's review hidden from other people. */
export async function reviewHidden(db, sightingId) {
  return Boolean((await subject(db, "sighting", sightingId))?.hidden);
}

/**
 * Staff decide an open report. Upholding one hides the review or removes the
 * reply it is about, for everyone but its owner, who is told and may appeal.
 * Nothing is deleted: somebody's diary entry, or their side of a conversation,
 * is theirs, and an appeal has to have something to put back.
 */
export async function resolveReport(db, reportId, staffId, status) {
  const upheld = status === "actioned";
  await db.transaction(async (tx) => {
    const filed = await tx
      .prepare("SELECT subject_type, subject_id FROM reports WHERE id = ? AND status = 'open'")
      .get(reportId);
    if (!filed) return;
    const before = upheld ? await subject(tx, filed.subject_type, filed.subject_id) : undefined;
    await tx
      .prepare(`UPDATE reports SET status = ?, resolved_by = ?, resolved_at = ${NOW} WHERE id = ?`)
      .run(upheld ? "actioned" : "dismissed", staffId, reportId);
    if (!before || before.hidden) return;
    if (filed.subject_type === "comment") {
      await tx.prepare(`UPDATE comments SET removed_at = ${NOW} WHERE id = ?`).run(filed.subject_id);
    }
    await tell(
      tx,
      before,
      `${
        filed.subject_type === "sighting"
          ? `Staff hid your ${before.name} from other people.`
          : "Staff removed a reply of yours."
      } You can ask them to look again, once.`,
    );
  });
}

/**
 * The owner asks staff to look again at what they hid. Once per review or
 * reply, ever: a second hide after a restore is final.
 *
 * @returns {Promise<boolean>} whether an appeal was filed
 */
export async function appeal(db, userId, { subjectType, subjectId, note = "" }) {
  const found = await subject(db, subjectType, subjectId);
  if (!found?.hidden || found.user_id !== userId) return false;
  const filed = await db
    .prepare(
      `INSERT INTO appeals (user_id, subject_type, subject_id, note)
       VALUES (?,?,?,?) ON CONFLICT DO NOTHING RETURNING id`,
    )
    .get(userId, subjectType, subjectId, String(note).slice(0, 2000));
  return Boolean(filed);
}

/** @returns {Promise<{ status: "open" | "restored" | "refused" } | undefined>} */
export async function appealFor(db, subjectType, subjectId) {
  return db
    .prepare("SELECT status FROM appeals WHERE subject_type = ? AND subject_id = ?")
    .get(subjectType, subjectId);
}

export async function openAppeals(db) {
  return db
    .prepare(
      `SELECT a.id, a.subject_type, a.subject_id, a.note, a.created_at, u.handle AS owner_handle,
              CASE a.subject_type
                WHEN 'sighting' THEN (SELECT s.review FROM sightings s WHERE s.id = a.subject_id)
                ELSE (SELECT c.body FROM comments c WHERE c.id = a.subject_id)
              END AS subject_summary,
              CASE a.subject_type
                WHEN 'sighting' THEN (SELECT s.id FROM sightings s WHERE s.id = a.subject_id)
                ELSE (SELECT c.sighting_id FROM comments c WHERE c.id = a.subject_id)
              END AS sighting_id,
              (SELECT string_agg(DISTINCT r.reason, ', ') FROM reports r
                WHERE r.subject_type = a.subject_type AND r.subject_id = a.subject_id
                  AND r.status = 'actioned') AS reasons
         FROM appeals a JOIN users u ON u.id = a.user_id
        WHERE a.status = 'open'
        ORDER BY a.created_at, a.id`,
    )
    .all();
}

/** Staff answer an open appeal: put the review or reply back, or leave it hidden. */
export async function resolveAppeal(db, appealId, staffId, restore) {
  await db.transaction(async (tx) => {
    const closed = await tx
      .prepare(
        `UPDATE appeals SET status = ?, resolved_by = ?, resolved_at = ${NOW}
          WHERE id = ? AND status = 'open' RETURNING subject_type, subject_id`,
      )
      .get(restore ? "restored" : "refused", staffId, appealId);
    if (!closed) return;
    const found = await subject(tx, closed.subject_type, closed.subject_id);
    if (!found) return;
    if (restore) {
      await tx
        .prepare(
          `UPDATE reports SET status = 'overturned'
            WHERE subject_type = ? AND subject_id = ? AND status = 'actioned'`,
        )
        .run(closed.subject_type, closed.subject_id);
      if (closed.subject_type === "comment") {
        await tx.prepare("UPDATE comments SET removed_at = NULL WHERE id = ?").run(closed.subject_id);
      }
    }
    await tell(
      tx,
      found,
      restore
        ? `Staff looked again and put your ${found.name} back.`
        : `Staff looked again and kept your ${found.name} ${closed.subject_type === "sighting" ? "hidden" : "removed"}.`,
    );
  });
}

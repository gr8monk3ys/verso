/**
 * Likes and comments, written against a database handle so the tests can
 * exercise them on an in-memory database. social.ts wraps them for the app.
 */
import { maskWords } from "../masked-words.mjs";
import { screenAndReport, screenVolume } from "./screening.mjs";
import { canSeeSighting } from "./sighting-store.mjs";

/** @param {any} db @param {number} sightingId */
async function ownerOf(db, sightingId) {
  return await db
    .prepare(
      `SELECT s.user_id, w.title AS work_title, w.slug AS work_slug
         FROM sightings s JOIN works w ON w.id = s.work_id WHERE s.id = ?`,
    )
    .get(sightingId);
}

/**
 * Like a sighting, or take the like back.
 *
 * @param {any} db @param {number} userId @param {number} sightingId
 * @returns {Promise<boolean>} whether the sighting is liked afterwards
 */
export async function toggleLike(db, userId, sightingId) {
  const existing = await db
    .prepare("SELECT 1 FROM likes WHERE user_id = ? AND sighting_id = ?")
    .get(userId, sightingId);
  if (existing) {
    await db.prepare("DELETE FROM likes WHERE user_id = ? AND sighting_id = ?").run(userId, sightingId);
    return false;
  }
  // A sighting id is enumerable; the like button not being shown is not a guard.
  if (!(await canSeeSighting(db, userId, sightingId))) return false;
  await db.prepare("INSERT INTO likes (user_id, sighting_id) VALUES (?, ?)").run(userId, sightingId);
  const owner = await ownerOf(db, sightingId);
  const actor = await db.prepare("SELECT handle FROM users WHERE id = ?").get(userId);
  if (owner && actor && owner.user_id !== userId) {
    await db
      .prepare("INSERT INTO notifications (user_id, kind, body, href) VALUES (?, 'like', ?, ?)")
      .run(owner.user_id, `@${actor.handle} liked your review of ${owner.work_title}.`, `/work/${owner.work_slug}`);
  }
  return true;
}

/** @param {any} db @param {number} userId @param {number} sightingId @param {string} body */
export async function addComment(db, userId, sightingId, body) {
  const text = maskWords(body).trim().slice(0, 2000);
  if (!text) return;
  if (!(await canSeeSighting(db, userId, sightingId))) return;
  const created = await db
    .prepare("INSERT INTO comments (sighting_id, user_id, body) VALUES (?, ?, ?) RETURNING id")
    .get(sightingId, userId, text);
  // Best-effort and off unless VERSO_LAYA_URL is set: a confident screen files
  // a report for a person to look at, and never hides anything.
  if (created) {
    await screenAndReport(db, { subjectType: "comment", subjectId: created.id, text }).catch(() => null);
    await screenVolume(db, { userId, subjectType: "comment", subjectId: created.id, text });
  }
  const owner = await ownerOf(db, sightingId);
  const actor = await db.prepare("SELECT handle FROM users WHERE id = ?").get(userId);
  if (owner && actor && owner.user_id !== userId) {
    await db
      .prepare("INSERT INTO notifications (user_id, kind, body, href) VALUES (?, 'comment', ?, ?)")
      .run(owner.user_id, `@${actor.handle} commented on your review.`, `/work/${owner.work_slug}`);
  }
}

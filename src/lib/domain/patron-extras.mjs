/** What a patron gets beyond the diary: a backdrop, a copy of any list, and longer stats. */
import { PATRON, isPatron } from "./patrons.mjs";
import { PUBLIC_SIGHTINGS, UNLISTED } from "./sighting-store.mjs";
import { slugify } from "../text.mjs";

/** Works that can go behind a profile: ones they have logged, with a picture, that anyone may see. */
const LOGGED_WITH_PICTURE = `w.image_url IS NOT NULL AND NOT ${UNLISTED("w.id")}
  AND EXISTS (SELECT 1 FROM sightings s WHERE s.work_id = w.id AND s.user_id = ?)`;

/**
 * @param {any} db @param {number} userId
 * @returns {Promise<{id: number, title: string, artist_display: string}[]>}
 */
export async function backdropChoices(db, userId) {
  return db
    .prepare(`SELECT w.id, w.title, w.artist_display FROM works w WHERE ${LOGGED_WITH_PICTURE} ORDER BY w.title, w.id`)
    .all(userId);
}

/** @param {any} db @param {number} userId @param {number | null} workId null takes it off */
export async function setBackdrop(db, userId, workId) {
  if (!(await isPatron(db, userId))) return;
  await db
    .prepare(
      `UPDATE patrons SET backdrop_work_id = (SELECT w.id FROM works w WHERE w.id = ? AND ${LOGGED_WITH_PICTURE})
        WHERE user_id = ?`,
    )
    .run(workId, userId, userId);
}

/**
 * @param {any} db @param {number} userId
 * @returns {Promise<{id: number, slug: string, title: string, artist_display: string, image_url: string} | undefined>}
 */
export async function backdropOf(db, userId) {
  return db
    .prepare(
      `SELECT w.id, w.slug, w.title, w.artist_display, w.image_url
         FROM patrons p JOIN works w ON w.id = p.backdrop_work_id
        WHERE p.user_id = ? AND w.image_url IS NOT NULL AND ${PATRON("p.user_id")}`,
    )
    .get(userId);
}

/**
 * Copy a list somebody made public into one's own, kept private until its new
 * owner says otherwise. The works and their order come along; the notes are
 * the other person's writing and do not.
 *
 * @param {any} db @param {number} userId @param {number} listId
 * @returns {Promise<string | undefined>} the new list's slug
 */
export async function copyList(db, userId, listId) {
  if (!(await isPatron(db, userId))) return undefined;
  return db.transaction(async (tx) => {
    const list = await tx
      .prepare(
        `SELECT l.title, l.is_ranked, u.handle FROM lists l JOIN users u ON u.id = l.user_id
          WHERE l.id = ? AND (l.user_id = ? OR (l.is_public = 1 AND u.is_private = 0
            AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = u.id AND b.blocked_id = ?)
                                                      OR (b.blocker_id = ? AND b.blocked_id = u.id))))`,
      )
      .get(listId, userId, userId, userId);
    if (!list) return undefined;
    const base = slugify(list.title);
    const taken = tx.prepare("SELECT 1 FROM lists WHERE user_id = ? AND slug = ?");
    let slug = base;
    for (let n = 2; await taken.get(userId, slug); n++) slug = `${base}-${n}`;
    const { id } = await tx
      .prepare(
        `INSERT INTO lists (user_id, slug, title, description, is_public, is_ranked)
         VALUES (?,?,?,?,0,?) RETURNING id`,
      )
      .get(userId, slug, list.title, `Copied from a list by @${list.handle}.`, list.is_ranked);
    await tx
      .prepare(
        `INSERT INTO list_items (list_id, work_id, position)
         SELECT ?, i.work_id, i.position FROM list_items i
          WHERE i.list_id = ? AND i.work_id IS NOT NULL AND NOT ${UNLISTED("i.work_id")}`,
      )
      .run(id, listId);
    return slug;
  });
}

/**
 * When what they look at was made, what it is, where it comes from, and where
 * they part ways with everyone else. Visitors see it counted from public
 * sightings only.
 *
 * @param {any} db @param {number} userId @param {number | null} viewerId
 */
export async function patronStats(db, userId, viewerId) {
  const mine = viewerId === userId ? "sightings" : PUBLIC_SIGHTINGS;
  const by = (value) =>
    db
      .prepare(
        `SELECT ${value} AS name, COUNT(DISTINCT w.id) AS n
           FROM ${mine} s JOIN works w ON w.id = s.work_id
          WHERE s.user_id = ? AND ${value} IS NOT NULL AND ${value} <> ''
          GROUP BY 1 ORDER BY n DESC, name LIMIT 8`,
      )
      .all(userId);
  const centuries = await db
    .prepare(
      `SELECT CASE WHEN w.date_begin > 0 THEN (w.date_begin + 99) / 100 ELSE (w.date_begin - 99) / 100 END AS century,
              COUNT(DISTINCT w.id) AS n
         FROM ${mine} s JOIN works w ON w.id = s.work_id
        WHERE s.user_id = ? AND w.date_begin <> 0
        GROUP BY century ORDER BY century`,
    )
    .all(userId);
  const apart = await db
    .prepare(
      `SELECT w.slug, w.title, w.artist_display, own.rating AS mine, others.rating AS others
         FROM (SELECT s.work_id, AVG(s.rating) AS rating FROM ${mine} s
                WHERE s.user_id = ? AND s.rating IS NOT NULL GROUP BY s.work_id) own
         JOIN (SELECT s.work_id, AVG(s.rating) AS rating FROM ${PUBLIC_SIGHTINGS} s
                WHERE s.user_id <> ? AND s.rating IS NOT NULL
                GROUP BY s.work_id HAVING COUNT(DISTINCT s.user_id) >= 2) others ON others.work_id = own.work_id
         JOIN works w ON w.id = own.work_id
        WHERE ABS(own.rating - others.rating) >= 2
        ORDER BY ABS(own.rating - others.rating) DESC, w.id LIMIT 6`,
    )
    .all(userId, userId);
  return { centuries, kinds: await by("w.classification"), cultures: await by("w.culture"), apart };
}

/** 19 is "19th century", -5 is "5th century BC". */
export function centuryName(century) {
  const n = Math.abs(century);
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix} century${century < 0 ? " BC" : ""}`;
}

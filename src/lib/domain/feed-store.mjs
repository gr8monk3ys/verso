/**
 * The feed and what fills it besides the people a member follows: artists,
 * venues and tags. Written against a database handle so the tests can run it on
 * an in-memory database; social.ts wraps it for the app.
 */
import { VISIBLE_COMMENTS } from "./moderation.mjs";
import { normalizeTag, notBlocked, PUBLIC_SIGHTINGS } from "./sighting-store.mjs";

/** How each kind of interest is checked to be real, and named on screen. */
const NAMED = {
  artist: "SELECT display_name AS name FROM artists WHERE slug = ?",
  venue: "SELECT name FROM venues WHERE slug = ?",
  tag: "SELECT ?::text AS name",
};

/**
 * Follow an artist, venue or tag, or stop following it.
 *
 * @param {any} db @param {number} userId
 * @param {string} kind "artist" | "venue" | "tag"
 * @param {string} key an artist's or venue's slug, or a tag as typed
 * @returns {Promise<boolean | null>} whether it is followed afterwards; null when there is no such thing
 */
export async function toggleInterest(db, userId, kind, key) {
  if (!Object.hasOwn(NAMED, kind)) return null;
  const stored = kind === "tag" ? normalizeTag(key) : String(key ?? "");
  if (!stored || !(await db.prepare(NAMED[kind]).get(stored))) return null;

  const removed = await db
    .prepare("DELETE FROM interests WHERE user_id = ? AND kind = ? AND key = ? RETURNING key")
    .get(userId, kind, stored);
  if (removed) return false;
  await db
    .prepare("INSERT INTO interests (user_id, kind, key) VALUES (?,?,?) ON CONFLICT DO NOTHING")
    .run(userId, kind, stored);
  return true;
}

/** @param {any} db @param {number} userId @param {string} kind @param {string} key */
export async function isInterested(db, userId, kind, key) {
  return Boolean(
    await db
      .prepare("SELECT 1 FROM interests WHERE user_id = ? AND kind = ? AND key = ?")
      .get(userId, kind, key),
  );
}

/**
 * The artists, venues and tags a member follows, with the name each goes by.
 * One whose artist or venue has since left the catalogue is not listed.
 *
 * @param {any} db @param {number} userId
 * @returns {Promise<{kind: string, key: string, name: string}[]>}
 */
export async function interestsOf(db, userId) {
  return await db
    .prepare(
      `SELECT i.kind, i.key, COALESCE(a.display_name, v.name, i.key) AS name
         FROM interests i
         LEFT JOIN artists a ON i.kind = 'artist' AND a.slug = i.key
         LEFT JOIN venues v ON i.kind = 'venue' AND v.slug = i.key
        WHERE i.user_id = ? AND (i.kind = 'tag' OR a.id IS NOT NULL OR v.id IS NOT NULL)
        ORDER BY i.kind, name`,
    )
    .all(userId);
}

/**
 * The activity feed: other people's public sightings that the viewer asked for,
 * by following the person, an artist of the work, the venue, or one of its tags.
 * Newest day first; within a day a review floats above a rating and a rating
 * above a bare log, because twelve "logged a work" rows in a row is what an
 * empty-feeling feed looks like even when the feed is full.
 *
 * @param {any} db @param {number} userId
 * @param {{limit?: number, offset?: number, reviewsOnly?: boolean, venue?: string}} [options]
 *   `venue` is a venue's slug; `reviewsOnly` keeps sightings whose review the viewer may read.
 */
export async function feed(db, userId, { limit = 30, offset = 0, reviewsOnly = false, venue } = {}) {
  return await db
    .prepare(
      `SELECT s.*,
              w.slug AS work_slug, w.title AS work_title, w.artist_display AS work_artist,
              w.date_display AS work_date, w.image_url AS work_image,
              v.name AS venue_name, v.slug AS venue_slug,
              u.handle, u.display_name,
              (SELECT COUNT(*) FROM likes l WHERE l.sighting_id = s.id) AS like_count,
              (SELECT COUNT(*) FROM ${VISIBLE_COMMENTS} c WHERE c.sighting_id = s.id) AS comment_count,
              (SELECT string_agg(t.tag::text, ',') FROM sighting_tags t WHERE t.sighting_id = s.id) AS tags
         FROM ${PUBLIC_SIGHTINGS} s
         JOIN users u ON u.id = s.user_id
         JOIN works w ON w.id = s.work_id
         LEFT JOIN venues v ON v.id = s.venue_id
        WHERE s.id IN (
                SELECT fs.id FROM sightings fs
                  JOIN follows f ON f.followee_id = fs.user_id AND f.follower_id = ?
                UNION
                SELECT fs.id FROM sightings fs
                  JOIN work_artists wa ON wa.work_id = fs.work_id
                  JOIN artists a ON a.id = wa.artist_id
                  JOIN interests i ON i.kind = 'artist' AND i.key = a.slug AND i.user_id = ?
                UNION
                SELECT fs.id FROM sightings fs
                  JOIN venues fv ON fv.id = fs.venue_id
                  JOIN interests i ON i.kind = 'venue' AND i.key = fv.slug AND i.user_id = ?
                UNION
                SELECT st.sighting_id FROM sighting_tags st
                  JOIN interests i ON i.kind = 'tag' AND i.key = st.tag AND i.user_id = ?)
          AND s.user_id <> ?
          AND ${notBlocked("s.user_id")}
          AND (NOT ?::boolean OR (s.review IS NOT NULL AND trim(s.review) <> ''))
          AND (?::text IS NULL OR v.slug = ?)
        ORDER BY s.created_at::date DESC,
                 (s.review IS NOT NULL AND trim(s.review) <> '') DESC,
                 (s.rating IS NOT NULL) DESC,
                 s.created_at DESC,
                 s.id DESC
        LIMIT ? OFFSET ?`,
    )
    .all(
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
      reviewsOnly,
      venue ?? null,
      venue ?? null,
      limit,
      offset,
    );
}

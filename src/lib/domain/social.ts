import "server-only";
import { all, db, get, run } from "@/lib/db";
import { hiddenUserIds, isBlockedEitherWay } from "@/lib/domain/moderation.mjs";
import { screenAndReport } from "@/lib/domain/screening.mjs";
import type { SightingCard } from "@/lib/domain/sightings";

/** Postgres equivalent of SQLite's datetime('now') — UTC, 'YYYY-MM-DD HH:MM:SS'. */
const NOW = "to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')";

export async function follow(followerId: number, followeeId: number) {
  if (followerId === followeeId) return;
  if (await isBlockedEitherWay(await db(), followerId, followeeId)) return;
  await run(
    "INSERT INTO follows (follower_id, followee_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
    followerId,
    followeeId,
  );
}

export async function unfollow(followerId: number, followeeId: number) {
  await run("DELETE FROM follows WHERE follower_id = ? AND followee_id = ?", followerId, followeeId);
}

export async function isFollowing(followerId: number, followeeId: number): Promise<boolean> {
  return Boolean(
    await get("SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?", followerId, followeeId),
  );
}

export async function followCounts(userId: number) {
  return {
    following: (await get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM follows WHERE follower_id = ?",
      userId,
    ))!.n,
    followers: (await get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM follows WHERE followee_id = ?",
      userId,
    ))!.n,
  };
}

export async function following(userId: number) {
  return all<{ id: number; handle: string; display_name: string; bio: string }>(
    `SELECT u.id, u.handle, u.display_name, u.bio
       FROM follows f JOIN users u ON u.id = f.followee_id
      WHERE f.follower_id = ? ORDER BY u.handle`,
    userId,
  );
}

export async function followers(userId: number) {
  return all<{ id: number; handle: string; display_name: string; bio: string }>(
    `SELECT u.id, u.handle, u.display_name, u.bio
       FROM follows f JOIN users u ON u.id = f.follower_id
      WHERE f.followee_id = ? ORDER BY u.handle`,
    userId,
  );
}

/**
 * The activity feed.
 *
 * Sightings from people you follow, newest first. Rated or reviewed sightings
 * float above bare logs from the same visit: twelve "logged a work" rows in a
 * row is what an empty-feeling feed looks like even when the feed is full.
 */
export async function feedForUser(
  userId: number,
  options: { limit?: number; offset?: number } = {},
): Promise<SightingCard[]> {
  const { limit = 30, offset = 0 } = options;
  // Blocking that leaves the blocked person in your feed is not blocking.
  const hidden = (await hiddenUserIds(await db(), userId)) as number[];
  const blockFilter = hidden.length
    ? `AND s.user_id NOT IN (${hidden.map(() => "?").join(",")})`
    : "";
  return all<SightingCard>(
    `SELECT s.*,
            w.slug AS work_slug, w.title AS work_title, w.artist_display AS work_artist,
            w.date_display AS work_date, w.image_url AS work_image,
            v.name AS venue_name, v.slug AS venue_slug,
            u.handle, u.display_name,
            (SELECT COUNT(*) FROM likes l WHERE l.sighting_id = s.id) AS like_count,
            (SELECT COUNT(*) FROM comments c WHERE c.sighting_id = s.id) AS comment_count,
            (SELECT string_agg(t.tag::text, ',') FROM sighting_tags t WHERE t.sighting_id = s.id) AS tags
       FROM sightings s
       JOIN follows f ON f.followee_id = s.user_id AND f.follower_id = ?
       JOIN users u ON u.id = s.user_id
       JOIN works w ON w.id = s.work_id
       LEFT JOIN venues v ON v.id = s.venue_id
      WHERE s.is_private = 0 AND u.is_private = 0 ${blockFilter}
      ORDER BY s.created_at::date DESC,
               (s.review IS NOT NULL AND trim(s.review) <> '') DESC,
               (s.rating IS NOT NULL) DESC,
               s.created_at DESC
      LIMIT ? OFFSET ?`,
    userId,
    ...hidden,
    limit,
    offset,
  );
}

/** Who to follow: people who log the works you log. */
export async function suggestedUsers(userId: number, limit = 5) {
  return all<{ id: number; handle: string; display_name: string; bio: string; overlap: number }>(
    `SELECT u.id, u.handle, u.display_name, u.bio, COUNT(DISTINCT s.work_id) AS overlap
       FROM sightings s
       JOIN users u ON u.id = s.user_id
      WHERE s.user_id <> ?
        AND u.is_private = 0
        AND s.user_id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?)
        AND s.work_id IN (SELECT work_id FROM sightings WHERE user_id = ?)
        AND s.user_id NOT IN (
          SELECT blocked_id FROM blocks WHERE blocker_id = ?
          UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?)
      GROUP BY u.id
      ORDER BY overlap DESC, u.handle
      LIMIT ?`,
    userId,
    userId,
    userId,
    userId,
    userId,
    limit,
  );
}

export async function toggleLike(userId: number, sightingId: number): Promise<boolean> {
  const existing = await get(
    "SELECT 1 FROM likes WHERE user_id = ? AND sighting_id = ?",
    userId,
    sightingId,
  );
  if (existing) {
    await run("DELETE FROM likes WHERE user_id = ? AND sighting_id = ?", userId, sightingId);
    return false;
  }
  const owner = await get<{ user_id: number; work_title: string; work_slug: string }>(
    `SELECT s.user_id, w.title AS work_title, w.slug AS work_slug
       FROM sightings s JOIN works w ON w.id = s.work_id WHERE s.id = ?`,
    sightingId,
  );
  if (owner && (await isBlockedEitherWay(await db(), userId, owner.user_id))) return false;
  await run("INSERT INTO likes (user_id, sighting_id) VALUES (?, ?)", userId, sightingId);
  const actor = await get<{ handle: string }>("SELECT handle FROM users WHERE id = ?", userId);
  if (owner && actor && owner.user_id !== userId) {
    await run(
      "INSERT INTO notifications (user_id, kind, body, href) VALUES (?, 'like', ?, ?)",
      owner.user_id,
      `@${actor.handle} liked your review of ${owner.work_title}.`,
      `/work/${owner.work_slug}`,
    );
  }
  return true;
}

export async function likedByUser(userId: number, sightingIds: number[]): Promise<Set<number>> {
  if (!sightingIds.length) return new Set();
  const placeholders = sightingIds.map(() => "?").join(",");
  const rows = await all<{ sighting_id: number }>(
    `SELECT sighting_id FROM likes WHERE user_id = ? AND sighting_id IN (${placeholders})`,
    userId,
    ...sightingIds,
  );
  return new Set(rows.map((row) => row.sighting_id));
}

export async function addComment(userId: number, sightingId: number, body: string) {
  const text = body.trim().slice(0, 2000);
  if (!text) return;
  const owner = await get<{ user_id: number; work_slug: string }>(
    `SELECT s.user_id, w.slug AS work_slug FROM sightings s
       JOIN works w ON w.id = s.work_id WHERE s.id = ?`,
    sightingId,
  );
  if (owner && (await isBlockedEitherWay(await db(), userId, owner.user_id))) return;
  const created = await get<{ id: number }>(
    "INSERT INTO comments (sighting_id, user_id, body) VALUES (?, ?, ?) RETURNING id",
    sightingId,
    userId,
    text,
  );
  // Best-effort and off unless VERSO_LAYA_URL is set: a confident screen files
  // a report for a person to look at, and never hides anything.
  if (created) {
    await screenAndReport(await db(), { subjectType: "comment", subjectId: created.id, text }).catch(
      () => null,
    );
  }
  const actor = await get<{ handle: string }>("SELECT handle FROM users WHERE id = ?", userId);
  if (owner && actor && owner.user_id !== userId) {
    await run(
      "INSERT INTO notifications (user_id, kind, body, href) VALUES (?, 'comment', ?, ?)",
      owner.user_id,
      `@${actor.handle} commented on your review.`,
      `/work/${owner.work_slug}`,
    );
  }
}

/** Comments on a sighting, minus anyone the viewer has blocked or who has blocked the viewer. */
export async function commentsFor(sightingId: number, viewerId: number | null) {
  return all<{
    id: number;
    body: string;
    created_at: string;
    handle: string;
    display_name: string;
  }>(
    `SELECT c.id, c.body, c.created_at, u.handle, u.display_name
       FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.sighting_id = ?
        AND NOT EXISTS (
          SELECT 1 FROM blocks b
           WHERE (b.blocker_id = ? AND b.blocked_id = c.user_id)
              OR (b.blocked_id = ? AND b.blocker_id = c.user_id))
      ORDER BY c.created_at`,
    sightingId,
    viewerId,
    viewerId,
  );
}

export async function notificationsFor(userId: number, limit = 30) {
  return all<{
    id: number;
    kind: string;
    body: string;
    href: string | null;
    created_at: string;
    read_at: string | null;
  }>(
    "SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?",
    userId,
    limit,
  );
}

export async function unreadNotificationCount(userId: number): Promise<number> {
  return (await get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL",
    userId,
  ))!.n;
}

export async function markNotificationsRead(userId: number) {
  await run(
    `UPDATE notifications SET read_at = ${NOW} WHERE user_id = ? AND read_at IS NULL`,
    userId,
  );
}

export async function recordEvent(userId: number | null, kind: string, meta?: unknown) {
  await run(
    "INSERT INTO events (user_id, kind, meta) VALUES (?, ?, ?)",
    userId,
    kind,
    meta === undefined ? null : JSON.stringify(meta),
  );
}

/**
 * Record an event at most once per user per window.
 *
 * The feed is server-rendered on every request, so a naive insert counts
 * prefetches, back-navigations and refreshes as feed opens — and the V1 gate
 * (§13) asks how often people *open* the feed, not how many times React asked
 * the server for it. Thirty minutes is the session boundary: coming back after
 * lunch is a second open, scrolling back up is not.
 */
export async function recordEventOncePerWindow(
  userId: number,
  kind: string,
  windowMinutes = 30,
): Promise<boolean> {
  const recent = await get(
    `SELECT 1 FROM events
      WHERE user_id = ? AND kind = ? AND at > to_char((now() AT TIME ZONE 'utc') - make_interval(mins => ?), 'YYYY-MM-DD HH24:MI:SS')
      LIMIT 1`,
    userId,
    kind,
    windowMinutes,
  );
  if (recent) return false;
  await recordEvent(userId, kind);
  return true;
}

export async function userByHandle(handle: string) {
  return get<{
    id: number;
    handle: string;
    display_name: string;
    bio: string;
    home_city: string | null;
    is_private: number;
    created_at: string;
    // Named columns, not `*`: this is a public profile lookup by handle, so
    // password_hash and email must not ride along on the object at all.
  }>(
    `SELECT id, handle, display_name, bio, home_city, is_private, created_at
       FROM users WHERE handle = ?`,
    handle.toLowerCase(),
  );
}

import "server-only";
import { PUBLIC_SIGHTINGS } from "@/lib/domain/sighting-store.mjs";
import { all, db, get, run } from "@/lib/db";
import { isBlockedEitherWay } from "@/lib/domain/moderation.mjs";
import * as feedStore from "@/lib/domain/feed-store.mjs";
import * as store from "@/lib/domain/social-store.mjs";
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

/** The activity feed; the rules are in feed-store.mjs. */
export async function feedForUser(
  userId: number,
  options: { limit?: number; offset?: number; reviewsOnly?: boolean; venue?: string } = {},
): Promise<SightingCard[]> {
  return (await feedStore.feed(await db(), userId, options)) as SightingCard[];
}

export type Interest = { kind: "artist" | "venue" | "tag"; key: string; name: string };

export async function toggleInterest(userId: number, kind: string, key: string) {
  return feedStore.toggleInterest(await db(), userId, kind, key);
}

export async function isInterested(userId: number, kind: Interest["kind"], key: string) {
  return feedStore.isInterested(await db(), userId, kind, key);
}

export async function interestsOf(userId: number): Promise<Interest[]> {
  return (await feedStore.interestsOf(await db(), userId)) as Interest[];
}

/** Who to follow: people who log the works you log. */
export async function suggestedUsers(userId: number, limit = 5) {
  return all<{ id: number; handle: string; display_name: string; bio: string; overlap: number }>(
    `SELECT u.id, u.handle, u.display_name, u.bio, COUNT(DISTINCT s.work_id) AS overlap
       FROM ${PUBLIC_SIGHTINGS} s
       JOIN users u ON u.id = s.user_id
      WHERE s.user_id <> ?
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
  return store.toggleLike(await db(), userId, sightingId);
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
  await store.addComment(await db(), userId, sightingId, body);
}

/**
 * Comments on a sighting, minus anyone the viewer has blocked or who has
 * blocked the viewer. One staff removed is left out for everyone but its
 * author, who gets it back with `removed_at` set and where its appeal stands.
 */
export async function commentsFor(sightingId: number, viewerId: number | null) {
  return all<{
    id: number;
    user_id: number;
    body: string;
    created_at: string;
    removed_at: string | null;
    appeal: "open" | "restored" | "refused" | null;
    handle: string;
    display_name: string;
  }>(
    `SELECT c.id, c.user_id, c.body, c.created_at, c.removed_at, u.handle, u.display_name,
            (SELECT a.status FROM appeals a
              WHERE a.subject_type = 'comment' AND a.subject_id = c.id) AS appeal
       FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.sighting_id = ?
        AND (c.removed_at IS NULL OR c.user_id = ?)
        AND NOT EXISTS (
          SELECT 1 FROM blocks b
           WHERE (b.blocker_id = ? AND b.blocked_id = c.user_id)
              OR (b.blocked_id = ? AND b.blocker_id = c.user_id))
      ORDER BY c.created_at, c.id`,
    sightingId,
    viewerId,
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

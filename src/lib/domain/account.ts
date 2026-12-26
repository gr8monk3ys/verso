import "server-only";
import { billing } from "@/lib/billing";
import { verifyPassword } from "@/lib/auth/password.mjs";
import { all, db, get, run } from "@/lib/db";
import { endPatronage } from "@/lib/domain/patrons.mjs";
import { maskWords } from "@/lib/masked-words.mjs";
import { deleteMedia } from "@/lib/media";
import { checkRateLimit } from "@/lib/rate-limit.mjs";

export type Profile = { displayName: string; bio: string; homeCity: string; isPrivate: boolean };

/** What a member says about themselves. An empty name falls back to the handle. */
export async function updateProfile(userId: number, profile: Profile) {
  await run(
    `UPDATE users SET display_name = COALESCE(NULLIF(?, ''), handle), bio = ?, home_city = ?, is_private = ?
      WHERE id = ?`,
    maskWords(profile.displayName).trim().slice(0, 80),
    maskWords(profile.bio).trim().slice(0, 500),
    maskWords(profile.homeCity).trim().slice(0, 80) || null,
    profile.isPrivate ? 1 : 0,
    userId,
  );
}

/**
 * Delete the account and everything hanging off it.
 *
 * Every foreign key in the schema cascades from users, so this is one DELETE.
 * Deliberately a hard delete rather than a soft flag: "we kept your diary but
 * hid it" is not what the button says.
 *
 * The catalogue is untouched — works, venues and displays are shared facts, not
 * the user's data. Their *sightings* go, which removes their contribution to
 * the on-view evidence too, and that is the correct trade.
 */
export async function deleteAccount(
  userId: number,
  password: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  // A session somebody else holds must not be a place to guess the password from.
  const limit = await checkRateLimit(await db(), `delete-account:${userId}`);
  if (!limit.ok) return limit;
  const stored = await get<{ password_hash: string }>(
    "SELECT password_hash FROM users WHERE id = ?",
    userId,
  );
  if (!stored || !verifyPassword(password, stored.password_hash)) {
    return { ok: false, error: "That password doesn't match." };
  }

  // Before anything else: once the account is gone, nobody can stop its payments.
  try {
    await endPatronage(await db(), billing()?.stripe ?? null, userId);
  } catch (error) {
    console.error("[patron] subscription not ended, so the account was not deleted", error);
    return { ok: false, error: "We could not end your patron payments just now, so nothing was deleted. Try again in a minute." };
  }

  // Collected before the cascade takes the rows that name them: photographs live
  // on disk, and only the sighting rows know which files were theirs.
  const photos = await all<{ photo_path: string }>(
    "SELECT photo_path FROM sightings WHERE user_id = ? AND photo_path IS NOT NULL",
    userId,
  );

  await run("DELETE FROM users WHERE id = ?", userId);
  await Promise.all(photos.map((row) => deleteMedia(row.photo_path)));
  return { ok: true };
}

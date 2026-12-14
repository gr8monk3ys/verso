/**
 * Fixed-window rate limiting, counted in the database so every instance and
 * every restart shares one count.
 *
 * Sign-in is limited per identifier rather than per IP: an attacker with a
 * botnet defeats IP limiting, and limiting by identifier is what protects the
 * account being attacked. It also means a shared office IP doesn't lock
 * everybody out.
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

// Keys carry text a visitor typed, and Postgres refuses an index entry much longer than this.
const bounded = (key) => key.slice(0, 200);

/**
 * Count one attempt against a key and say whether it is within the limit.
 * The count is one statement, so attempts arriving together cannot each read
 * the same number and all pass.
 *
 * @param {any} db
 * @param {string} key
 * @param {{max?: number, windowMs?: number, now?: number}} [options]
 * @returns {Promise<{ok: true} | {ok: false, error: string, retryAfterMs: number}>}
 */
export async function checkRateLimit(db, key, options = {}) {
  const max = options.max ?? MAX_ATTEMPTS;
  const windowMs = options.windowMs ?? WINDOW_MS;
  const now = options.now ?? Date.now();

  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
         reset_at = CASE WHEN rate_limits.reset_at <= ? THEN excluded.reset_at ELSE rate_limits.reset_at END
       RETURNING count, reset_at`,
    )
    .get(bounded(key), now + windowMs, now, now);

  // A window that just opened is the moment to drop the ones that have closed,
  // so the table holds only keys seen within a window however many are tried.
  if (row.count === 1) {
    await db.prepare("DELETE FROM rate_limits WHERE reset_at <= ?").run(now);
  }

  if (row.count <= max) return { ok: true };
  const retryAfterMs = row.reset_at - now;
  return {
    ok: false,
    error: `Too many attempts. Try again in ${Math.ceil(retryAfterMs / 60000)} minutes.`,
    retryAfterMs,
  };
}

/**
 * Called on success, so a legitimate user who mistyped twice isn't punished.
 *
 * @param {any} db
 * @param {string} key
 * @returns {Promise<void>}
 */
export async function clearRateLimit(db, key) {
  await db.prepare("DELETE FROM rate_limits WHERE key = ?").run(bounded(key));
}

/**
 * The address the nearest proxy saw, from an X-Forwarded-For header. A proxy
 * appends what it saw, so only the last entry is its word; everything before
 * it is whatever the client sent. Only meaningful behind exactly one proxy we
 * run or rent, which is what VERSO_TRUST_PROXY declares.
 *
 * @param {string | null | undefined} header
 * @returns {string | null}
 */
export function proxiedClientAddress(header) {
  return header?.split(",").at(-1)?.trim() || null;
}

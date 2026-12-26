import "server-only";
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { plainAddress } from "@/lib/address.mjs";
import { all, db, get, run } from "@/lib/db";
import { maskWords } from "@/lib/masked-words.mjs";
import { hashPassword, verifyPassword } from "@/lib/auth/password.mjs";
import { demoAccounts } from "@/lib/auth/demo.mjs";
import { signInPath } from "@/lib/auth/sign-in-path";
import { checkRateLimit, clearRateLimit, proxiedClientAddress } from "@/lib/rate-limit.mjs";

export const SESSION_COOKIE = "verso_session";
const SESSION_DAYS = 90;
const NOW = "to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')";

export type User = {
  id: number;
  handle: string;
  display_name: string;
  email: string | null;
  bio: string;
  home_city: string | null;
  is_private: number;
  created_at: string;
};

export async function createSession(userId: number): Promise<string> {
  // The opportunistic moment pruneSessions was written for. Nothing else called
  // it, so expired rows accumulated for the life of the database.
  await pruneSessions();
  const id = randomBytes(32).toString("hex");
  await run(
    `INSERT INTO sessions (id, user_id, expires_at)
     VALUES (?, ?, to_char((now() AT TIME ZONE 'utc') + make_interval(days => ?), 'YYYY-MM-DD HH24:MI:SS'))`,
    id,
    userId,
    SESSION_DAYS,
  );
  return id;
}

export async function setSessionCookie(sessionId: string) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

/**
 * Columns named rather than `u.*`: this object is handed to every page, so a
 * future component that spreads it must not be able to serialise password_hash
 * into an RSC payload. What isn't selected can't leak.
 */
const USER_COLUMNS =
  "u.id, u.handle, u.display_name, u.email, u.bio, u.home_city, u.is_private, u.created_at";

/**
 * The session a request presents: a phone's bearer token, or a browser's
 * cookie. A request that carries a token is judged by the token alone, so one
 * that has ended never falls back to whoever a cookie belongs to.
 */
async function presentedSession(): Promise<string | undefined> {
  const authorization = (await headers()).get("authorization");
  if (authorization) return /^Bearer ([0-9a-f]{64})$/.exec(authorization)?.[1];
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function currentUser(): Promise<User | null> {
  const sessionId = await presentedSession();
  if (!sessionId) return null;
  return (
    (await get<User>(
      `SELECT ${USER_COLUMNS} FROM users u
         JOIN sessions s ON s.user_id = u.id
        WHERE s.id = ? AND s.expires_at > ${NOW}`,
      sessionId,
    )) ?? null
  );
}

/**
 * The signed-in user, or a trip to sign-in that comes back to `next`: the path
 * of the page that needed them, or of the page an action's form is on.
 */
export async function requireUser(next: string): Promise<User> {
  const user = await currentUser();
  if (!user) redirect(signInPath(next));
  return user;
}

/** Sign a phone out: ends the session its token names and no other. */
export async function endPresentedSession() {
  const sessionId = await presentedSession();
  if (sessionId) await run("DELETE FROM sessions WHERE id = ?", sessionId);
}

export async function endSession() {
  const jar = await cookies();
  const sessionId = jar.get(SESSION_COOKIE)?.value;
  if (sessionId) await run("DELETE FROM sessions WHERE id = ?", sessionId);
  jar.delete(SESSION_COOKIE);
}

const HANDLE_PATTERN = /^[a-z0-9_]{2,20}$/;

export async function registerUser(input: {
  handle: string;
  displayName?: string;
  email?: string;
  password: string;
}): Promise<{ ok: true; userId: number } | { ok: false; error: string }> {
  const handle = input.handle.trim().toLowerCase();
  if (!HANDLE_PATTERN.test(handle)) {
    return { ok: false, error: "Handles are 2–20 characters: a–z, 0–9, underscore." };
  }
  if (maskWords(handle) !== handle) {
    return { ok: false, error: "Choose another handle." };
  }
  if (input.password.length < 8) {
    return { ok: false, error: "Use at least 8 characters." };
  }
  if (await get("SELECT 1 FROM users WHERE handle = ?", handle)) {
    return { ok: false, error: "That handle is taken." };
  }
  const typed = input.email?.trim() ?? "";
  const email = typed ? plainAddress(typed) : null;
  if (typed && !email) {
    return { ok: false, error: "That email does not look right. Use one address, like you@example.org." };
  }
  if (email && (await get("SELECT 1 FROM users WHERE lower(email) = ?", email))) {
    return { ok: false, error: "That email is already registered." };
  }
  const created = await get<{ id: number }>(
    `INSERT INTO users (handle, display_name, email, password_hash)
     VALUES (?, ?, ?, ?) RETURNING id`,
    handle,
    maskWords(input.displayName).trim() || handle,
    email,
    hashPassword(input.password),
  );
  return { ok: true, userId: created!.id };
}

export async function authenticate(
  identifier: string,
  password: string,
): Promise<{ ok: true; userId: number } | { ok: false; error: string }> {
  const key = identifier.trim().toLowerCase();
  const user = await get<{ id: number; password_hash: string }>(
    "SELECT id, password_hash FROM users WHERE handle = ? OR lower(email) = ?",
    key,
    key,
  );
  // Same message either way: a distinct "no such user" is a handle oracle.
  if (!user || !verifyPassword(password, user.password_hash)) {
    return { ok: false, error: "Those details don't match an account." };
  }
  return { ok: true, userId: user.id };
}

/**
 * Password for session, under the per-account limit. The one way in for the
 * sign-in page and the phone, so they share one count of wrong passwords.
 */
export async function signIn(
  identifier: string,
  password: string,
): Promise<{ ok: true; userId: number; sessionId: string } | { ok: false; error: string; retryAfterMs?: number }> {
  const key = `signin:${identifier.trim().toLowerCase()}`;
  const limit = await checkRateLimit(await db(), key);
  if (!limit.ok) return limit;

  const result = await authenticate(identifier, password);
  if (!result.ok) return result;
  await clearRateLimit(await db(), key);
  return { ...result, sessionId: await createSession(result.userId) };
}

/**
 * Everyone's sign-ups share this ceiling. It is high because it has to let a
 * busy day through: set low, one person refreshing a form locks the door for
 * everybody. The per-address limit below is the real brake, where it can run.
 */
const SIGNUP_CEILING = { max: 200 };

/** A new account and its first session, for the sign-up page and the phone, under one count. */
export async function signUp(
  input: Parameters<typeof registerUser>[0],
  forwardedFor: string | null,
): Promise<{ ok: true; userId: number; sessionId: string } | { ok: false; error: string; retryAfterMs?: number }> {
  const store = await db();
  // The header is the client's to write unless a proxy of ours overwrites it, as Vercel always does.
  const address =
    process.env.VERSO_TRUST_PROXY === "1" || process.env.VERCEL ? proxiedClientAddress(forwardedFor) : null;
  if (address) {
    const perAddress = await checkRateLimit(store, `signup:${address}`);
    if (!perAddress.ok) return perAddress;
  }
  const limit = await checkRateLimit(store, "signup", SIGNUP_CEILING);
  if (!limit.ok) return limit;

  const result = await registerUser(input);
  if (!result.ok) return result;
  return { ...result, sessionId: await createSession(result.userId) };
}

/** Housekeeping; called opportunistically rather than on a timer. */
export async function pruneSessions() {
  await run(`DELETE FROM sessions WHERE expires_at <= ${NOW}`);
}

export async function listDemoUsers() {
  return demoAccounts(all);
}

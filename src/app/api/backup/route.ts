import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function sameSecret(given: string, expected: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The local store as one snapshot, for `scripts/backup.mjs` on the same machine.
 * A local store can be open in one process only, and while the app runs that
 * process is this one, so the backup has to ask here.
 *
 * It answers to VERSO_BACKUP_TOKEN alone, and is a 404 to everyone else so it
 * cannot be told apart from a route that does not exist. Next fills in
 * X-Forwarded-For with the socket's address when no proxy sent one, so a
 * request that came through a proxy, which is every request from outside, is
 * turned away before the token is looked at.
 */
export async function GET(request: Request) {
  const token = process.env.VERSO_BACKUP_TOKEN;
  const from = request.headers.get("x-forwarded-for") ?? "";
  const given = request.headers.get("authorization") ?? "";
  if (!token || !LOOPBACK.has(from) || !sameSecret(given, `Bearer ${token}`)) {
    return new Response("Not found", { status: 404 });
  }

  const dump = (await db()).dump;
  if (!dump) return new Response("Managed Postgres keeps its own backups", { status: 501 });
  return new Response(new Uint8Array(await dump()), {
    headers: { "content-type": "application/gzip", "cache-control": "no-store" },
  });
}

import { timingSafeEqual } from "node:crypto";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function sameSecret(given: string, expected: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Whether a request is one of the operator's own jobs on this machine: the
 * backup, the mail run. Such a route answers to VERSO_BACKUP_TOKEN alone, and
 * is a 404 to everyone else so it cannot be told apart from a route that does
 * not exist. Next fills in X-Forwarded-For with the socket's address when no
 * proxy sent one, so a request that came through a proxy, which is every
 * request from outside, is turned away before the token is looked at.
 */
export function fromThisMachine(request: Request) {
  const token = process.env.VERSO_BACKUP_TOKEN;
  const from = request.headers.get("x-forwarded-for") ?? "";
  const given = request.headers.get("authorization") ?? "";
  return Boolean(token) && LOOPBACK.has(from) && sameSecret(given, `Bearer ${token}`);
}

/**
 * Whether a request is the host's scheduler, on a deployment with no machine
 * of its own to run a timer. Vercel sends CRON_SECRET with each scheduled
 * request (vercel.json); it opens the mail run and nothing else.
 */
export function fromScheduler(request: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  return secret.length >= 16 && sameSecret(request.headers.get("authorization") ?? "", `Bearer ${secret}`);
}

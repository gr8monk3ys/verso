import "server-only";
import { db } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit.mjs";

/**
 * Write-path limits.
 *
 * Auth was rate limited from the start; the social write paths were not, which
 * left comment and follow spam with nothing in the way but a report queue nobody
 * is staffing yet. The numbers are set well above real use and only bite scripts:
 * 30 comments an hour is far more than anybody writes about paintings, and 120
 * follows an hour is more than a person can meaningfully choose.
 *
 * Deliberately *not* applied to logging a sighting. A visit is fifteen works and
 * a retrospective import is hundreds in a sitting — throttling the core loop to
 * stop spam would break the one behaviour the product exists to encourage, and a
 * flood of sightings harms nobody else's feed the way a flood of comments does.
 */
const HOUR = 60 * 60 * 1000;
const WRITE_LIMITS = {
  comment: { max: 30, windowMs: HOUR },
  follow: { max: 120, windowMs: HOUR },
  like: { max: 300, windowMs: HOUR },
  list: { max: 30, windowMs: HOUR },
  report: { max: 20 },
};

/** Count one write by this member. The web and the phone share the count. */
export async function countWrite(kind: keyof typeof WRITE_LIMITS, userId: number) {
  return checkRateLimit(await db(), `${kind}:${userId}`, WRITE_LIMITS[kind]);
}

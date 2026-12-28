import { mailRun } from "@/lib/mail-run";

export const dynamic = "force-dynamic";

/** The most seconds a hosted function gets for one run; one run's work is bounded in mail-store.mjs. */
export const maxDuration = 300;

/**
 * The mail run on Vercel, where there is no machine to run a timer. The
 * trigger in vercel.json gives this function no public address: only Vercel's
 * scheduler can start it, so there is no secret to set. Anywhere else nothing
 * keeps the public out, so there it does not exist.
 */
export async function POST() {
  return process.env.VERCEL ? mailRun() : new Response("Not found", { status: 404 });
}

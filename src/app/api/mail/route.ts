import { baseUrl } from "@/lib/base-url";
import { db } from "@/lib/db";
import { sendAlerts, sendDigests } from "@/lib/domain/mail-store.mjs";
import { fromScheduler, fromThisMachine } from "@/lib/internal-request";
import { sendMail } from "@/lib/mailer.mjs";

export const dynamic = "force-dynamic";

/** The most seconds a hosted function gets for one run; one run's work is bounded in mail-store.mjs. */
export const maxDuration = 300;

/** One mail run: the watchlist alerts nobody has been mailed yet, then the weekly summaries that are due. */
async function mailRun() {
  const database = await db();
  const alerts = await sendAlerts(database, sendMail, baseUrl());
  const digests = await sendDigests(database, sendMail, baseUrl());
  return Response.json({ alerts, digests });
}

const notFound = () => new Response("Not found", { status: 404 });

/** A timer on the same machine asks every few minutes (ops/verso-mail.timer.example). */
export async function POST(request: Request) {
  return fromThisMachine(request) ? mailRun() : notFound();
}

/** The host's scheduler asks where there is no such machine (vercel.json). */
export async function GET(request: Request) {
  return fromScheduler(request) ? mailRun() : notFound();
}

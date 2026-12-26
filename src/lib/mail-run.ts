import { baseUrl } from "@/lib/base-url";
import { db } from "@/lib/db";
import { sendAlerts, sendDigests } from "@/lib/domain/mail-store.mjs";
import { sendMail } from "@/lib/mailer.mjs";

/** One mail run: the watchlist alerts nobody has been mailed yet, then the weekly summaries that are due. */
export async function mailRun() {
  const database = await db();
  const alerts = await sendAlerts(database, sendMail, baseUrl());
  const digests = await sendDigests(database, sendMail, baseUrl());
  return Response.json({ alerts, digests });
}

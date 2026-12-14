import { baseUrl } from "@/lib/base-url";
import { db } from "@/lib/db";
import { sendAlerts, sendDigests } from "@/lib/domain/mail-store.mjs";
import { fromThisMachine } from "@/lib/internal-request";
import { sendMail } from "@/lib/mailer.mjs";

export const dynamic = "force-dynamic";

/**
 * One mail run: the watchlist alerts nobody has been mailed yet, then the
 * weekly summaries that are due. A timer on the same machine calls it every
 * few minutes (ops/verso-mail.timer.example); nothing else sends this mail.
 * shortcut: answers on loopback only, like the backup, so a deployment with no machine of its own has nothing to call it; give it its own token and drop the loopback test when one needs mail
 */
export async function POST(request: Request) {
  if (!fromThisMachine(request)) return new Response("Not found", { status: 404 });
  const database = await db();
  const alerts = await sendAlerts(database, sendMail, baseUrl());
  const digests = await sendDigests(database, sendMail, baseUrl());
  return Response.json({ alerts, digests });
}

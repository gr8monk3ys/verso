import { fromThisMachine } from "@/lib/internal-request";
import { mailRun } from "@/lib/mail-run";

export const dynamic = "force-dynamic";

/** A timer on the same machine asks every few minutes (ops/verso-mail.timer.example). */
export async function POST(request: Request) {
  return fromThisMachine(request) ? mailRun() : new Response("Not found", { status: 404 });
}

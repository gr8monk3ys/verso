import { db } from "@/lib/db";
import { fromThisMachine } from "@/lib/internal-request";

export const dynamic = "force-dynamic";

/**
 * The local store as one snapshot, for `scripts/backup.mjs` on the same machine.
 * A local store can be open in one process only, and while the app runs that
 * process is this one, so the backup has to ask here.
 */
export async function GET(request: Request) {
  if (!fromThisMachine(request)) return new Response("Not found", { status: 404 });

  const dump = (await db()).dump;
  if (!dump) return new Response("Managed Postgres keeps its own backups", { status: 501 });
  return new Response(new Uint8Array(await dump()), {
    headers: { "content-type": "application/gzip", "cache-control": "no-store" },
  });
}

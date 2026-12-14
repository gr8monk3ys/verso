"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { IMPORT_MAX_BYTES, IMPORT_TOO_LARGE, importSightings } from "@/lib/domain/export-store.mjs";
import { recordEvent } from "@/lib/domain/social";
import { checkRateLimit } from "@/lib/rate-limit.mjs";

export type ImportState =
  | { error: string }
  | { added: number; already: number; unknown: { title: string; artist: string }[] }
  | undefined;

export async function importAction(_state: ImportState, formData: FormData): Promise<ImportState> {
  const user = await currentUser();
  if (!user) redirect("/sign-in");

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Choose the JSON file you downloaded from the export page." };
  }
  if (file.size > IMPORT_MAX_BYTES) {
    return { error: IMPORT_TOO_LARGE };
  }

  const store = await db();
  const limit = await checkRateLimit(store, `import:${user.id}`, { max: 10 });
  if (!limit.ok) return { error: limit.error };

  let contents: unknown;
  try {
    contents = JSON.parse(await file.text());
  } catch {
    return { error: "That file is not JSON. Use “Download JSON” on the export page." };
  }

  const result = await importSightings(store, user.id, contents);
  if ("error" in result) return result;

  await recordEvent(user.id, "import", { added: result.added, unknown: result.unknown.length });
  revalidatePath(`/u/${user.handle}`, "layout");
  return result;
}

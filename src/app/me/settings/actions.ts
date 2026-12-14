"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { db, run } from "@/lib/db";
import { setMailPreferences } from "@/lib/domain/mail-store.mjs";

export async function updateProfileAction(formData: FormData) {
  const user = await requireUser("/me/settings");

  await run(
    `UPDATE users SET display_name = ?, bio = ?, home_city = ?, is_private = ?
      WHERE id = ?`,
    String(formData.get("display_name") ?? "").trim().slice(0, 80) || user.handle,
    String(formData.get("bio") ?? "").trim().slice(0, 500),
    String(formData.get("home_city") ?? "").trim().slice(0, 80) || null,
    formData.get("is_private") === "on" ? 1 : 0,
    user.id,
  );

  revalidatePath("/me/settings");
  revalidatePath(`/u/${user.handle}`);
}

export async function updateMailAction(formData: FormData) {
  const user = await requireUser("/me/settings");
  await setMailPreferences(await db(), user.id, {
    alerts: formData.get("mail_alerts") === "on",
    digest: formData.get("mail_digest") === "on",
  });
  revalidatePath("/me/settings");
}

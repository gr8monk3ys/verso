"use server";

import { revalidatePath } from "next/cache";
import { plainAddress } from "@/lib/address.mjs";
import { requireUser } from "@/lib/auth/session";
import { baseUrl } from "@/lib/base-url";
import { db, run } from "@/lib/db";
import { setMailPreferences } from "@/lib/domain/mail-store.mjs";
import { confirmEmail, sendMail } from "@/lib/mailer.mjs";
import { checkRateLimit } from "@/lib/rate-limit.mjs";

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

const DAY_MS = 24 * 60 * 60 * 1000;

export async function updateMailAction(formData: FormData) {
  const user = await requireUser("/me/settings");
  const database = await db();
  const unconfirmed = await setMailPreferences(database, user.id, {
    alerts: formData.get("mail_alerts") === "on",
    digest: formData.get("mail_digest") === "on",
  });
  // Counted per address, not per account: it is the address that must not be flooded with requests.
  const address = plainAddress(user.email);
  if (
    unconfirmed &&
    address &&
    (await checkRateLimit(database, `mail-confirm:${address}`, { max: 3, windowMs: DAY_MS })).ok
  ) {
    await sendMail({
      to: address,
      ...confirmEmail(user.handle, `${baseUrl()}/confirm-mail/${unconfirmed}`),
    });
  }
  revalidatePath("/me/settings");
}

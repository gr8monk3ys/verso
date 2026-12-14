"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { unsubscribe } from "@/lib/domain/mail-store.mjs";

export async function unsubscribeAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  await unsubscribe(await db(), token);
  // The same answer whether or not the token was anyone's: the page is not a way to test one.
  redirect(`/unsubscribe/${encodeURIComponent(token)}?done=1`);
}

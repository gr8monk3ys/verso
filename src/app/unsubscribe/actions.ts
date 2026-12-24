"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { confirmMail, unsubscribe } from "@/lib/domain/mail-store.mjs";

export async function unsubscribeAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  await unsubscribe(await db(), token);
  // The same answer whether or not the token was anyone's: the page is not a way to test one.
  redirect(`/unsubscribe/${encodeURIComponent(token)}?done=1`);
}

export async function confirmMailAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const confirmed = await confirmMail(await db(), token);
  redirect(`/confirm-mail/${encodeURIComponent(token)}?done=${confirmed ? "1" : "0"}`);
}

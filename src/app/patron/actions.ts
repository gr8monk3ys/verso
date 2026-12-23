"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { baseUrl } from "@/lib/base-url";
import { billing } from "@/lib/billing";
import { db } from "@/lib/db";
import { copyList, setBackdrop } from "@/lib/domain/patron-extras.mjs";
import { checkoutUrl } from "@/lib/domain/patrons.mjs";
import { checkRateLimit } from "@/lib/rate-limit.mjs";

/** To Stripe's payment page, or for a patron to the page that manages the subscription. */
export async function patronAction() {
  const user = await requireUser("/patron");
  const setup = billing();
  if (!setup) redirect("/patron");
  const limit = await checkRateLimit(await db(), `patron:${user.id}`, { max: 20 });
  if (!limit.ok) redirect("/patron?problem=1");

  let url: string;
  try {
    url = await checkoutUrl(await db(), setup.stripe, user, { priceId: setup.priceId, baseUrl: baseUrl() });
  } catch (error) {
    console.error("[patron] Stripe refused or could not be reached", error);
    redirect("/patron?problem=1");
  }
  redirect(url);
}

export async function setBackdropAction(formData: FormData) {
  const user = await requireUser("/patron");
  await setBackdrop(await db(), user.id, Number(formData.get("work_id")) || null);
  revalidatePath(`/u/${user.handle}`);
  redirect(`/u/${user.handle}`);
}

export async function copyListAction(formData: FormData) {
  const user = await requireUser("/patron");
  const slug = await copyList(await db(), user.id, Number(formData.get("list_id")));
  redirect(slug ? `/u/${user.handle}/list/${slug}` : "/patron");
}

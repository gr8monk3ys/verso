"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/staff";
import { settleMissingWork } from "@/lib/domain/missing-works.mjs";
import { resolveAppeal, resolveReport } from "@/lib/domain/moderation.mjs";

export async function resolveReportAction(formData: FormData) {
  const staff = await requireStaff();
  await resolveReport(
    await db(),
    Number(formData.get("report_id")),
    staff.id,
    formData.get("decision") === "uphold" ? "actioned" : "dismissed",
  );
  revalidatePath("/internal/moderation");
}

export async function resolveAppealAction(formData: FormData) {
  const staff = await requireStaff();
  await resolveAppeal(
    await db(),
    Number(formData.get("appeal_id")),
    staff.id,
    formData.get("decision") === "restore",
  );
  revalidatePath("/internal/moderation");
}

export async function settleMissingWorkAction(formData: FormData) {
  await requireStaff();
  const decision = String(formData.get("decision"));
  const id = Number(formData.get("request_id"));
  const result = await settleMissingWork(await db(), id, {
    decision: decision === "add" || decision === "same" ? decision : "refuse",
    title: String(formData.get("title") ?? ""),
    artist: String(formData.get("artist") ?? ""),
    sameAs: String(formData.get("same_as") ?? ""),
  });
  revalidatePath("/internal/moderation");
  if ("error" in result) redirect(`/internal/moderation?missing=${id}&problem=${encodeURIComponent(result.error)}`);
  redirect("/internal/moderation");
}

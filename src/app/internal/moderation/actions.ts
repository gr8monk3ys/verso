"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/staff";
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

export async function resolveWorkRequestAction(formData: FormData) {
  await requireStaff();
  await (await db())
    .prepare("UPDATE work_requests SET status = ? WHERE id = ?")
    .run(String(formData.get("status")) === "added" ? "added" : "rejected",
         Number(formData.get("request_id")));
  revalidatePath("/internal/moderation");
}

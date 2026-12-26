import { db } from "@/lib/db";
import { report } from "@/lib/domain/moderation.mjs";
import { phoneReportSchema } from "@/lib/domain/phone-api";
import { bodyOf, forMember, within } from "@/lib/phone-route";
import { countWrite } from "@/lib/write-limits";

/** Files a report for a person to read. The same report twice is one. */
export const POST = forMember(async ({ user, request }) => {
  const { type, id, reason, note } = await bodyOf(request, phoneReportSchema);
  within(await countWrite("report", user.id));
  await report(await db(), { reporterId: user.id, subjectType: type, subjectId: id, reason, note });
});

import { reportAction } from "@/app/sighting/actions";
import { REPORT_REASONS } from "@/lib/domain/moderation.mjs";

/** The fields of a report on a review or a reply; the page puts the disclosure around it. */
export function ReportForm({
  subjectType,
  subjectId,
  next,
}: {
  subjectType: "sighting" | "comment";
  subjectId: number;
  next: string;
}) {
  const what = subjectType === "comment" ? "this reply" : "this review";
  return (
    <form action={reportAction} className="mt-2 space-y-2">
      <input type="hidden" name="subject_type" value={subjectType} />
      <input type="hidden" name="subject_id" value={subjectId} />
      <input type="hidden" name="next" value={next} />
      <select name="reason" className="field text-sm" aria-label={`What is wrong with ${what}`}>
        {REPORT_REASONS.map((reason: { value: string; label: string }) => (
          <option key={reason.value} value={reason.value}>
            {reason.label}
          </option>
        ))}
      </select>
      <input
        name="note"
        className="field text-sm"
        placeholder="Anything else? (optional)"
        aria-label="Anything else? (optional)"
      />
      <button className="btn px-3 py-1 text-sm">Send report</button>
    </form>
  );
}

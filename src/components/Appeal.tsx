import { appealAction } from "@/app/sighting/actions";

/**
 * Where the owner's one appeal stands on something staff hid, or the form to
 * make it. Shown only to the owner, and only while it is hidden.
 */
export function Appeal({
  subjectType,
  subjectId,
  sightingId,
  status,
}: {
  subjectType: "sighting" | "comment";
  subjectId: number;
  sightingId: number;
  status: "open" | "restored" | "refused" | null;
}) {
  if (status === "open") {
    return <p className="mt-2">You asked staff to look again. A person will read it.</p>;
  }
  if (status) {
    return <p className="mt-2">Staff have already looked at this again, and that decision stands.</p>;
  }
  const noteId = `appeal-${subjectType}-${subjectId}`;
  return (
    <form action={appealAction} className="mt-2 space-y-2">
      <input type="hidden" name="subject_type" value={subjectType} />
      <input type="hidden" name="subject_id" value={subjectId} />
      <input type="hidden" name="sighting_id" value={sightingId} />
      <label htmlFor={noteId} className="block">
        Why it should come back (optional)
      </label>
      <input id={noteId} name="note" className="field text-sm" maxLength={2000} />
      <button className="btn px-3 py-1 text-sm">Ask staff to look again</button>
    </form>
  );
}

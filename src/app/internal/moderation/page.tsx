import Link from "next/link";
import { all, db } from "@/lib/db";
import { requireStaff } from "@/lib/auth/staff";
import { resolveAppealAction, resolveReportAction, settleMissingWorkAction } from "./actions";
import { formatRelative } from "@/lib/format";
import { openAppeals } from "@/lib/domain/moderation.mjs";
import { AUTOMATED_NOTE_PREFIX } from "@/lib/domain/screening.mjs";

export const dynamic = "force-dynamic";

/**
 * The moderation queue.
 *
 * Nothing here is automatic. Report counts do not hide anything on their own,
 * because brigading a review you disagree with would otherwise be a one-click
 * delete button — the same gaming problem R7 raises about points, wearing a
 * different coat. A person decides, and the heaviest available action is
 * hiding a review or a reply from other people: nothing is deleted, and its
 * owner can ask once for a second look, which lands under Appeals here.
 */
export default async function ModerationPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requireStaff();
  const { missing, problem } = await searchParams;

  const reports = await all<{
    id: number;
    subject_type: string;
    subject_id: number;
    reason: string;
    note: string;
    created_at: string;
    reporter_handle: string | null;
    subject_summary: string | null;
    subject_owner: string | null;
  }>(
    `SELECT r.*, u.handle AS reporter_handle,
            CASE r.subject_type
              WHEN 'sighting' THEN (SELECT w.title FROM sightings s JOIN works w ON w.id = s.work_id WHERE s.id = r.subject_id)
              WHEN 'comment'  THEN (SELECT c.body FROM comments c WHERE c.id = r.subject_id)
              WHEN 'user'     THEN (SELECT h.handle FROM users h WHERE h.id = r.subject_id)
              WHEN 'work'     THEN (SELECT w2.title FROM works w2 WHERE w2.id = r.subject_id)
            END AS subject_summary,
            CASE r.subject_type
              WHEN 'sighting' THEN (SELECT o.handle FROM sightings s2 JOIN users o ON o.id = s2.user_id WHERE s2.id = r.subject_id)
              WHEN 'comment'  THEN (SELECT o2.handle FROM comments c2 JOIN users o2 ON o2.id = c2.user_id WHERE c2.id = r.subject_id)
            END AS subject_owner
       FROM reports r LEFT JOIN users u ON u.id = r.reporter_id
      WHERE r.status = 'open'
      ORDER BY r.created_at`,
  );

  const appeals: {
    id: number;
    subject_type: "sighting" | "comment";
    subject_summary: string | null;
    sighting_id: number | null;
    owner_handle: string;
    reasons: string | null;
    note: string;
    created_at: string;
  }[] = await openAppeals(await db());

  const requests = await all<{
    id: number;
    title: string;
    artist: string;
    location: string;
    note: string;
    created_at: string;
    venue_name: string | null;
    handle: string | null;
    slug: string | null;
    date_display: string | null;
  }>(
    `SELECT q.*, v.name AS venue_name, u.handle, w.slug, w.date_display
       FROM work_requests q
       LEFT JOIN works w ON w.id = q.work_id
       LEFT JOIN venues v ON v.id = q.venue_id
       LEFT JOIN users u ON u.id = q.user_id
      WHERE q.status = 'open'
      ORDER BY q.created_at`,
  );

  return (
    <div className="pb-10">
      <h1 className="display text-4xl md:text-5xl">Moderation</h1>
      <p className="mt-1 max-w-prose text-sm text-[var(--color-muted)]">
        Reports are queue items, not verdicts. Nothing is hidden by report count.
      </p>

      <h2 className="section-title mt-8 mb-2">Reports ({reports.length})</h2>
      {reports.length === 0 ? (
        <p className="text-sm text-[var(--color-muted)]">Nothing open.</p>
      ) : (
        <ul className="divide-y divide-[var(--color-line)] border-y rule">
          {reports.map((report) => (
            <li key={report.id} className="py-3">
              <p className="text-sm">
                <span className="caption mr-2">{report.subject_type}</span>
                {report.subject_type === "sighting" ? (
                  <Link href={`/sighting/${report.subject_id}`} className="underline">
                    {report.subject_summary ?? `#${report.subject_id}`}
                  </Link>
                ) : (
                  (report.subject_summary ?? `#${report.subject_id}`)
                )}
                {report.subject_owner && (
                  <span className="text-[var(--color-muted)]"> · by @{report.subject_owner}</span>
                )}
              </p>
              <p className="mt-1 text-xs text-[var(--color-muted)]">
                {report.reason}
                {report.note ? ` — ${report.note}` : ""} · reported by{" "}
                {report.reporter_handle
                  ? `@${report.reporter_handle}`
                  : report.note.startsWith(AUTOMATED_NOTE_PREFIX)
                    ? "the automated screen"
                    : "a deleted account"} ·{" "}
                {formatRelative(report.created_at)}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {(report.subject_type === "sighting" || report.subject_type === "comment") && (
                  <form action={resolveReportAction}>
                    <input type="hidden" name="report_id" value={report.id} />
                    <input type="hidden" name="decision" value="uphold" />
                    <button className="btn px-3 py-1 text-sm">
                      {report.subject_type === "sighting" ? "Hide the review" : "Remove the reply"}
                    </button>
                  </form>
                )}
                <form action={resolveReportAction}>
                  <input type="hidden" name="report_id" value={report.id} />
                  <input type="hidden" name="decision" value="dismiss" />
                  <button className="btn btn-ghost px-3 py-1 text-sm">Nothing wrong here</button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h2 className="section-title mt-10 mb-2">Appeals ({appeals.length})</h2>
      <p className="mb-2 max-w-prose text-xs text-[var(--color-muted)]">
        The owner of something hidden here asks for a second look. Each review or reply gets one.
      </p>
      {appeals.length === 0 ? (
        <p className="text-sm text-[var(--color-muted)]">Nothing open.</p>
      ) : (
        <ul className="divide-y divide-[var(--color-line)] border-y rule">
          {appeals.map((appeal) => (
            <li key={appeal.id} className="py-3">
              <p className="text-sm">
                <span className="caption mr-2">{appeal.subject_type === "sighting" ? "review" : "reply"}</span>
                {appeal.subject_summary ?? "(deleted since)"}
                <span className="text-[var(--color-muted)]"> · by @{appeal.owner_handle}</span>
              </p>
              <p className="mt-1 text-xs text-[var(--color-muted)]">
                hidden for: {appeal.reasons ?? "unknown"}
                {appeal.note ? ` — they say: ${appeal.note}` : ""} · asked {formatRelative(appeal.created_at)}
                {appeal.sighting_id && (
                  <>
                    {" · "}
                    <Link href={`/sighting/${appeal.sighting_id}`} className="underline">
                      see it in place
                    </Link>
                  </>
                )}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <form action={resolveAppealAction}>
                  <input type="hidden" name="appeal_id" value={appeal.id} />
                  <input type="hidden" name="decision" value="restore" />
                  <button className="btn px-3 py-1 text-sm">Put it back</button>
                </form>
                <form action={resolveAppealAction}>
                  <input type="hidden" name="appeal_id" value={appeal.id} />
                  <input type="hidden" name="decision" value="refuse" />
                  <button className="btn btn-ghost px-3 py-1 text-sm">Keep it hidden</button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h2 className="section-title mt-10 mb-2">Missing works ({requests.length})</h2>
      <p className="mb-2 max-w-prose text-xs text-[var(--color-muted)]">
        Somebody stood in front of a work that isn&apos;t in the catalogue and logged it. Only
        they can see it until you decide. Correct the title and artist before you add it.
      </p>
      {requests.length === 0 ? (
        <p className="text-sm text-[var(--color-muted)]">Nothing open.</p>
      ) : (
        <ul className="divide-y divide-[var(--color-line)] border-y rule">
          {requests.map((request) => (
            <li key={request.id} className="py-3">
              <p className="text-sm">
                {request.slug ? (
                  <Link href={`/work/${request.slug}`} className="underline">
                    {request.title}
                  </Link>
                ) : (
                  <strong>{request.title}</strong>
                )}
                {request.artist ? ` — ${request.artist}` : ""}
                {request.date_display ? `, ${request.date_display}` : ""}
              </p>
              <p className="mt-1 text-xs text-[var(--color-muted)]">
                {request.venue_name ?? "unknown venue"}
                {request.location ? ` · ${request.location}` : ""} · from{" "}
                {request.handle ? `@${request.handle}` : "a deleted account"} ·{" "}
                {formatRelative(request.created_at)}
                {request.note ? ` — ${request.note}` : ""}
              </p>
              {missing === String(request.id) && typeof problem === "string" && (
                <p role="alert" className="mt-2 text-sm">
                  {problem}
                </p>
              )}
              <form action={settleMissingWorkAction} className="mt-2 flex flex-wrap items-end gap-2">
                <input type="hidden" name="request_id" value={request.id} />
                <label className="text-xs">
                  Title
                  <input name="title" className="field mt-1" defaultValue={request.title} />
                </label>
                <label className="text-xs">
                  Artist
                  <input name="artist" className="field mt-1" defaultValue={request.artist} />
                </label>
                <button name="decision" value="add" className="btn px-3 py-1 text-sm">
                  Add to catalogue
                </button>
                <button name="decision" value="refuse" className="btn btn-ghost px-3 py-1 text-sm">
                  Can&apos;t add
                </button>
              </form>
              <form action={settleMissingWorkAction} className="mt-2 flex flex-wrap items-end gap-2">
                <input type="hidden" name="request_id" value={request.id} />
                <label className="text-xs">
                  Already here, at this address
                  <input name="same_as" className="field mt-1" placeholder="/work/the-harvesters" required />
                </label>
                <button name="decision" value="same" className="btn btn-ghost px-3 py-1 text-sm">
                  It is this one
                </button>
                <Link
                  href={`/search?q=${encodeURIComponent(`${request.title} ${request.artist}`.trim())}`}
                  className="py-1 text-sm underline"
                >
                  Search for it
                </Link>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

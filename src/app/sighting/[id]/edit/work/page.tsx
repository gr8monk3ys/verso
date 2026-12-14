import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/session";
import { sightingById } from "@/lib/domain/sightings";
import { searchWorks } from "@/lib/domain/works";
import { Plate } from "@/components/Plate";
import { changeSightingWorkAction } from "@/app/sighting/actions";
import { displayArtist, displayTitle } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Change the work" };

/**
 * Capture is one tap on a suggestion, so the suggestion next to the right one
 * gets tapped too. This puts the sighting on the work that was meant.
 */
export default async function ChangeWorkPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";

  const user = await currentUser();
  if (!user) redirect("/sign-in");

  const sighting = await sightingById(Number(id), user.id);
  if (!sighting || sighting.user_id !== user.id) notFound();

  const results = query.length >= 2 ? await searchWorks(query, { limit: 20 }) : [];
  const others = results.filter((work) => work.id !== sighting.work_id);

  return (
    <div className="pb-10">
      <p className="label-caps">
        <Link href={`/sighting/${sighting.id}/edit`}>← Back</Link>
      </p>
      <h1 className="display mt-1 text-2xl">Which work was it?</h1>
      <p className="mt-2 max-w-prose text-sm text-[var(--color-muted)]">
        This sighting is on {displayTitle(sighting.work_title)}. Find the work you saw and it moves
        there, with its date, rating, review, tags and photograph.
      </p>

      <form className="mt-6 flex gap-2">
        <label className="sr-only" htmlFor="work-query">
          Find the work
        </label>
        <input
          id="work-query"
          name="q"
          defaultValue={query}
          placeholder="Title, artist, medium…"
          className="field"
          autoCapitalize="none"
          autoComplete="off"
          autoFocus
        />
        <button className="btn btn-primary px-4">Search</button>
      </form>

      {query.length >= 2 && others.length === 0 && (
        <p className="mt-6 text-sm text-[var(--color-muted)]">No other work matches “{query}”.</p>
      )}

      {others.length > 0 && (
        <ul className="mt-4 divide-y divide-[var(--color-line)] border-y rule">
          {others.map((work) => (
            <li key={work.id} className="flex items-center gap-3 py-3">
              <div className="w-14 shrink-0">
                <Plate title={work.title} artist={work.artist_display} imageUrl={work.image_url} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="display text-base">{displayTitle(work.title)}</p>
                <p className="truncate text-sm text-[var(--color-muted)]">
                  {displayArtist(work.artist_display)}
                  {work.date_display ? ` · ${work.date_display}` : ""}
                </p>
                <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-[var(--color-muted)]">
                  {work.venue_name && <span>{work.venue_name}</span>}
                  {work.location_label && <span>{work.location_label}</span>}
                </p>
              </div>
              <form action={changeSightingWorkAction} className="shrink-0">
                <input type="hidden" name="sighting_id" value={sighting.id} />
                <input type="hidden" name="work_id" value={work.id} />
                <button className="btn" aria-label={`It was ${displayTitle(work.title)}`}>
                  This one
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

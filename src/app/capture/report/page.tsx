import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { similarWorks } from "@/lib/domain/missing-works.mjs";
import { activeVenues } from "@/lib/domain/venues";
import { displayArtist, displayTitle, todayIso } from "@/lib/format";
import { addMissingWorkAction } from "./actions";
import { Plate } from "@/components/Plate";
import { VenueOptions } from "@/components/VenueOptions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Add a missing work — Verso" };

/**
 * "It's on the wall in front of me and it isn't in your catalogue."
 *
 * The capture screen is the one place the product cannot afford a dead end: a
 * person is standing in a gallery with ten seconds of patience. So what they
 * read off the label becomes a work they can log now, and staff check it
 * after. Works the catalogue may already have are offered first, because a
 * second copy of a painting splits its reviews in two.
 */
export default async function MissingWorkPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await requireUser("/capture/report");

  const params = await searchParams;
  const typed = (name: string) => (typeof params[name] === "string" ? params[name] : "");
  const venues = await activeVenues();
  const checked = typed("check") !== "";
  const similar = checked
    ? await similarWorks(await db(), { title: typed("title"), artist: typed("artist") })
    : [];

  return (
    <div className="max-w-prose pb-10">
      <h1 className="display text-2xl">Not in the catalogue?</h1>
      <p className="mt-2 text-sm text-[var(--color-muted)]">
        Copy what the label says and it goes in your diary now. Other people see it once we have
        checked it.
      </p>

      {typed("full") && (
        <p role="alert" className="mt-4 text-sm">
          That is a lot of works in a short time. Nothing was added; try again later.
        </p>
      )}

      {similar.length > 0 && (
        <section className="mt-6 border rule px-4 py-3">
          <h2 className="label-caps">Is it one of these?</h2>
          <ul className="mt-1 divide-y divide-[var(--color-line)]">
            {similar.map((work) => (
              <li key={work.id}>
                <Link href={`/work/${work.slug}`} className="flex items-center gap-3 py-2">
                  <div className="w-12 shrink-0">
                    <Plate title={work.title} artist={work.artist_display} imageUrl={work.image_url} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="display text-base leading-tight">{displayTitle(work.title)}</p>
                    <p className="truncate text-sm text-[var(--color-muted)]">
                      {displayArtist(work.artist_display)}
                      {work.date_display ? ` · ${work.date_display}` : ""}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <form action={addMissingWorkAction} className="mt-6 space-y-4">
        {checked && <input type="hidden" name="sure" value="1" />}
        <label className="block">
          <span className="label-caps">Title</span>
          <input
            name="title"
            className="field mt-1"
            required
            maxLength={300}
            defaultValue={typed("title")}
            autoFocus={!checked}
          />
        </label>
        <label className="block">
          <span className="label-caps">Artist</span>
          <input name="artist" className="field mt-1" maxLength={300} defaultValue={typed("artist")} />
        </label>
        <label className="block">
          <span className="label-caps">When it was made</span>
          <input name="date" className="field mt-1" maxLength={80} placeholder="1931" defaultValue={typed("date")} />
        </label>
        <label className="block">
          <span className="label-caps">Where</span>
          <select name="venue_id" defaultValue={typed("venue_id") || typed("venue")} className="field mt-1">
            <option value="">Not listed</option>
            <VenueOptions venues={venues} />
          </select>
        </label>
        <label className="block">
          <span className="label-caps">Room or gallery number</span>
          <input
            name="location"
            className="field mt-1"
            maxLength={120}
            placeholder="Gallery 634"
            defaultValue={typed("location")}
          />
        </label>
        <label className="block">
          <span className="label-caps">Day you saw it</span>
          <input
            type="date"
            name="seen_on"
            className="field mt-1"
            max={todayIso()}
            defaultValue={checked ? typed("seen_on") : todayIso()}
          />
        </label>
        <label className="block">
          <span className="label-caps">Anything else</span>
          <input
            name="note"
            className="field mt-1"
            maxLength={1000}
            placeholder="Accession number, medium, the museum if it is not listed"
            defaultValue={typed("note")}
          />
        </label>
        <button className="btn btn-primary">
          {similar.length > 0 ? "None of these, add it" : "Add it and log it"}
        </button>
      </form>
    </div>
  );
}

import Link from "next/link";
import { pageMetadata } from "@/lib/seo";
import { popularChart } from "@/lib/domain/works";
import { Plate } from "@/components/Plate";
import { Stars } from "@/components/Stars";
import { displayArtist, displayTitle, pluralize } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata({
  path: "/popular",
  title: "Popular · Verso",
  description: "The works people are logging right now.",
});

/**
 * The way in that is not a search box.
 *
 * Until now every path into the catalogue started with knowing what you wanted
 * to look up, which is fine for a diary and useless for discovery — the whole
 * reason Letterboxd's front page is a chart rather than a search field. A
 * catalogue of 10,000 objects with no chart is a database.
 *
 * Ranked by distinct people rather than sightings, so one regular cannot set the
 * front page. The heading is written from the window the query actually had to
 * use: a quiet week says "this month" rather than quietly showing all-time under
 * a heading that claims otherwise.
 */
export default async function PopularPage() {
  const { label, window, works } = await popularChart(24);

  return (
    <div className="wide pb-10">
      <header className="pb-4">
        <h1 className="display text-5xl">Popular {label}</h1>
        <p className="mt-4 max-w-prose text-[var(--color-muted)]">
          Ranked by how many different people logged each work
          {window === "week" ? " in the last seven days" : ""}
          {window === "month" ? " in the last thirty days" : ""}. Seeing the same
          painting four times counts once — this is what people are stopping in
          front of, not who visits most.
        </p>
      </header>

      {works.length === 0 ? (
        <p className="py-8 text-sm text-[var(--color-muted)]">
          Nothing has been logged yet. The first person to log a work puts it here.
        </p>
      ) : (
        <ol className="grid grid-cols-2 gap-x-5 gap-y-10 py-8 sm:grid-cols-3 md:gap-x-8 lg:grid-cols-4">
          {works.map((work, index) => (
            <li key={work.id}>
              <Link href={`/work/${work.slug}`}>
                <Plate
                    title={work.title}
                    artist={work.artist_display}
                    imageUrl={work.image_url}
                  />
                <p className="display mt-3 line-clamp-2 text-lg leading-snug">
                  {index + 1}. {displayTitle(work.title)}
                </p>
                <p className="truncate text-sm text-[var(--color-muted)]">
                  {displayArtist(work.artist_display)}
                </p>
              </Link>
              <p className="mt-1.5 flex items-center gap-2 text-xs text-[var(--color-muted)]">
                <Stars value={work.avg_rating == null ? null : Math.round(work.avg_rating * 2)} />
                <span>{pluralize(work.logger_count, "logger")}</span>
              </p>
              {work.venue_name && (
                <p className="mt-0.5 truncate text-xs text-[var(--color-muted)]">
                  {work.location_label ?? work.venue_name}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

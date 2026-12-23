import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import {
  exhibitionBySlug,
  exhibitionSummary,
  exhibitionWorks,
} from "@/lib/domain/venues";
import { sightingsForExhibition } from "@/lib/domain/sightings";
import { currentUser } from "@/lib/auth/session";
import { likedByUser } from "@/lib/domain/social";
import { Plate } from "@/components/Plate";
import { Stars } from "@/components/Stars";
import { SightingItem } from "@/components/SightingItem";
import { displayTitle, formatSeenOn, pluralize } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const exhibition = await exhibitionBySlug(slug);
  if (!exhibition) return { title: "Not here — Verso" };
  return pageMetadata({
    path: `/exhibition/${exhibition.slug}`,
    title: `${exhibition.title} — Verso`,
    description: `${exhibition.title} at ${exhibition.venue_name}: the works people logged there and how they rated them.`,
  });
}

export default async function ExhibitionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const exhibition = await exhibitionBySlug(slug);
  if (!exhibition) notFound();

  const user = await currentUser();
  const works = await exhibitionWorks(exhibition.id);
  const summary = await exhibitionSummary(exhibition.id);
  const sightings = await sightingsForExhibition(exhibition.id, 20, user?.id ?? null);
  const liked = user
    ? await likedByUser(user.id, sightings.map((sighting) => sighting.id))
    : new Set<number>();

  // Three states, not two: real listings include announced shows that have not
  // opened, and the museum's "Ongoing" installations, which have no end date.
  const today = new Date().toISOString().slice(0, 10);
  const status =
    exhibition.starts_on && exhibition.starts_on > today
      ? `opens ${formatSeenOn(exhibition.starts_on)}`
      : exhibition.ends_on == null
        ? "ongoing"
        : exhibition.ends_on >= today
          ? `on now · until ${formatSeenOn(exhibition.ends_on)}`
          : "closed";

  return (
    <div className="pb-10">
      <header className="border-b rule pb-4">
        <p className="caption">
          <Link href={`/venue/${exhibition.venue_slug}`}>{exhibition.venue_name}</Link>
        </p>
        <h1 className="display mt-1 text-3xl">{exhibition.title}</h1>
        {exhibition.subtitle && (
          <p className="text-[var(--color-muted)]">{exhibition.subtitle}</p>
        )}
        <p className="mt-2 text-sm text-[var(--color-muted)]">{status}</p>
        {exhibition.description && (
          <p className="mt-3 max-w-prose text-sm">{exhibition.description}</p>
        )}
        {exhibition.url && (
          <p className="mt-2 text-xs">
            <a
              href={exhibition.url}
              rel="noreferrer noopener"
              className="text-[var(--color-muted)] underline"
            >
              Exhibition page at {exhibition.venue_name} →
            </a>
          </p>
        )}
      </header>

      {/* The roll-up: an exhibition is interesting here as a grouping of works
          people logged, not as a listing. */}
      <section className="grid grid-cols-2 gap-px border-b rule bg-[var(--color-line)] md:grid-cols-4">
        {[
          ["works", works.length],
          ["visitors logging", summary.visitors],
          ["sightings", summary.sightings],
          [
            "average rating",
            summary.avg_rating != null ? summary.avg_rating.toFixed(1) : "—",
          ],
        ].map(([label, value]) => (
          <div key={String(label)} className="bg-[var(--color-label)] px-3 py-4">
            <div className="display text-xl">{value}</div>
            <div className="caption mt-1">{label}</div>
          </div>
        ))}
      </section>

      <section className="py-6">
        <h2 className="section-title mb-2">In the show</h2>
        {works.length === 0 && (
          <p className="text-sm text-[var(--color-muted)]">
            The museum doesn&apos;t publish an object list, so this builds itself:
            log a work while you&apos;re at the show and it appears here.
          </p>
        )}
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
          {works.map((work) => (
            <li key={work.id}>
              <Link href={`/work/${work.slug}`}>
                <Plate
                  title={work.title}
                  artist={work.artist_display}
                  imageUrl={work.image_url}
                />
                <p className="mt-1 truncate text-xs">{displayTitle(work.title)}</p>
                <p className="text-[11px] text-[var(--color-muted)]">
                  {work.avg_rating != null && <Stars value={Math.round(work.avg_rating * 2)} />}
                  {work.sighting_count > 0 && ` ${work.sighting_count}`}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-t rule pt-4">
        <h2 className="section-title mb-2">
          {pluralize(sightings.length, "sighting")} from this show
        </h2>
        {sightings.length === 0 ? (
          <p className="text-sm text-[var(--color-muted)]">Nobody has logged this yet.</p>
        ) : (
          sightings.map((sighting) => (
            <SightingItem
              key={sighting.id}
              sighting={sighting}
              liked={liked.has(sighting.id)}
              canLike={Boolean(user)}
              next={`/exhibition/${slug}`}
            />
          ))
        )}
      </section>
    </div>
  );
}

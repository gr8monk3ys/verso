import Link from "next/link";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth/session";
import {
  feedForUser,
  interestsOf,
  likedByUser,
  recordEventOncePerWindow,
  suggestedUsers,
} from "@/lib/domain/social";
import { catalogueStats } from "@/lib/domain/stats";
import { unratedCount } from "@/lib/domain/sightings";
import { activeVenues, currentExhibitions } from "@/lib/domain/venues";
import { forTheFrontDoor, popularChart, searchWorks } from "@/lib/domain/works";
import { SightingItem } from "@/components/SightingItem";
import { Plate } from "@/components/Plate";
import { displayArtist, displayTitle, pluralize, worksHere } from "@/lib/format";
import { toggleFollowAction } from "@/app/actions";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { page: pageParam, reviews, venue: venueParam } = await searchParams;
  const page = Math.max(0, Number(pageParam ?? 0) || 0);
  const reviewsOnly = reviews === "1";
  const venue = typeof venueParam === "string" && venueParam ? venueParam : undefined;
  const user = await currentUser();
  if (!user) return <Landing />;

  // The V1 gate measures feed opens. Deduplicated per half hour so it counts
  // openings rather than renders — this page is dynamic, and prefetches and
  // back-navigations would otherwise inflate it (§13).
  await recordEventOncePerWindow(user.id, "feed_open");

  const PAGE = 30;
  const feed = await feedForUser(user.id, { limit: PAGE, offset: page * PAGE, reviewsOnly, venue });
  const followedVenues = (await interestsOf(user.id)).filter((item) => item.kind === "venue");
  const narrowed = reviewsOnly || venue !== undefined;
  /** This feed with one thing changed; an undefined value drops that part of the address. */
  const feedHref = (change: { reviews?: boolean; venue?: string; page?: number }) => {
    const next = { reviews: reviewsOnly, venue, page: 0, ...change };
    const query = new URLSearchParams();
    if (next.reviews) query.set("reviews", "1");
    if (next.venue) query.set("venue", next.venue);
    if (next.page) query.set("page", String(next.page));
    return query.size ? `/?${query}` : "/";
  };
  const chip = (on: boolean) =>
    `py-1.5 ${on ? "font-semibold text-[var(--color-ink)]" : "text-[var(--color-muted)]"}`;
  const liked = await likedByUser(
    user.id,
    feed.map((item) => item.id),
  );
  const unrated = await unratedCount(user.id);
  const suggestions = feed.length < 5 && !narrowed ? await suggestedUsers(user.id, 5) : [];

  return (
    <div className="wide">
      {unrated > 0 && (
        <Link
          href="/me/queue"
          className="mb-8 flex items-center justify-between slip px-5 py-3.5"
        >
          <span className="text-sm">
            <strong className="font-semibold">
              {pluralize(unrated, "sighting")}
            </strong>{" "}
            waiting for a rating.
          </span>
          <span className="text-sm text-[var(--color-muted)]">Rate them →</span>
        </Link>
      )}

      <h1 className="display text-4xl md:text-5xl">Recent</h1>

      <nav aria-label="Narrow the feed" className="mb-6 mt-3 flex flex-wrap items-center gap-x-5 text-sm">
        <Link
          href={feedHref({ reviews: false })}
          aria-current={reviewsOnly ? undefined : "true"}
          className={chip(!reviewsOnly)}
        >
          Everything
        </Link>
        <Link
          href={feedHref({ reviews: true })}
          aria-current={reviewsOnly ? "true" : undefined}
          className={chip(reviewsOnly)}
        >
          Reviews only
        </Link>
        {followedVenues.length > 0 && (
          <>
            <span aria-hidden className="text-[var(--color-line)]">
              |
            </span>
            <Link
              href={feedHref({ venue: undefined })}
              aria-current={venue ? undefined : "true"}
              className={chip(!venue)}
            >
              Anywhere
            </Link>
            {followedVenues.map((item) => (
              <Link
                key={item.key}
                href={feedHref({ venue: item.key })}
                aria-current={venue === item.key ? "true" : undefined}
                className={chip(venue === item.key)}
              >
                {item.name}
              </Link>
            ))}
          </>
        )}
      </nav>

      {feed.length === 0 && narrowed ? (
        <div className="slip p-6 text-center">
          <p className="display text-xl">Nothing here yet.</p>
          <p className="mt-2 text-sm text-[var(--color-muted)]">
            No sighting in your feed fits what you narrowed it to.
          </p>
          <Link href="/" className="btn mt-4 inline-flex">
            Show everything
          </Link>
        </div>
      ) : feed.length === 0 ? (
        <div className="slip p-6 text-center">
          <p className="display text-xl">Your feed is empty.</p>
          <p className="mt-2 text-sm text-[var(--color-muted)]">
            Follow a few people, an artist or a museum, or log something — a feed is
            downstream of a habit, not the other way round.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <Link href="/capture" className="btn btn-primary">
              Log a work
            </Link>
            <Link href="/popular" className="btn">
              See what&apos;s popular
            </Link>
            <Link href="/people" className="btn">
              Find people
            </Link>
          </div>
        </div>
      ) : (
        feed.map((sighting) => (
          <SightingItem
            key={sighting.id}
            sighting={sighting}
            liked={liked.has(sighting.id)}
            canLike
            next="/"
          />
        ))
      )}

      {(page > 0 || feed.length === PAGE) && (
        <nav className="mt-6 flex justify-between text-sm">
          {page > 0 ? <Link href={feedHref({ page: page - 1 })}>← Newer</Link> : <span />}
          {feed.length === PAGE && <Link href={feedHref({ page: page + 1 })}>Older →</Link>}
        </nav>
      )}

      {suggestions.length > 0 && (
        <section className="mt-8">
          <h2 className="section-title mb-2">People who log what you log</h2>
          <ul className="max-w-2xl divide-y divide-[var(--color-line)]">
            {suggestions.map((person) => (
              <li key={person.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link href={`/u/${person.handle}`} className="block truncate">
                    {person.display_name}{" "}
                    <span className="text-[var(--color-muted)]">@{person.handle}</span>
                  </Link>
                  <p className="truncate text-xs text-[var(--color-muted)]">
                    {pluralize(person.overlap, "work")} in common
                  </p>
                </div>
                <form action={toggleFollowAction}>
                  <input type="hidden" name="user_id" value={person.id} />
                  <input type="hidden" name="next" value="/" />
                  <button className="btn px-3 py-1.5 text-sm">Follow</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

async function Landing() {
  const stats = await catalogueStats();
  const venues = await activeVenues();
  const exhibitions = await currentExhibitions(3);
  const chart = await popularChart(24);
  const popular = forTheFrontDoor(chart.works);
  // Until enough has been logged to rank, the wall holds the best-known works and says so.
  const quiet = popular.length < 6;
  const pictured = (quiet ? forTheFrontDoor(await searchWorks("", { limit: 60 })) : popular).filter((work) => work.image_url);
  const hung = pictured.slice(0, 8);
  const grid = quiet ? pictured.slice(8, 20) : popular.slice(0, 12);

  return (
    <div className="wide pb-8">
      <section className="grid gap-x-16 gap-y-6 pb-12 pt-4 md:grid-cols-[1.25fr_1fr] md:items-end md:pb-16 md:pt-10">
        <h1 className="display text-5xl leading-[1.02] sm:text-6xl lg:text-[5.25rem]">
          Log the art you actually see.
        </h1>
        <div>
          <p className="max-w-md text-lg leading-relaxed text-[var(--color-muted)]">
            Verso is a diary for artworks. Every painting, bronze and altarpiece you
            stop in front of, with a date, a rating and a note. Search it in ten
            years, and take it with you if you leave.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/sign-up" className="btn btn-primary">
              Start your diary
            </Link>
            <Link href="/search" className="btn">
              Browse the catalogue
            </Link>
          </div>
        </div>
      </section>

      {/* What people are stopping in front of, hung in a row that runs off the wall. */}
      {hung.length > 0 && (
        <ul
          aria-label={quiet ? "Works you can log" : "Works people are logging"}
          className="mx-[calc(50%-50vw)] flex gap-6 overflow-x-auto px-[calc(50vw-50%)] pb-12 [scrollbar-width:none] md:gap-10"
        >
          {hung.map((work) => (
            <li key={work.id} className="shrink-0">
              <Link href={`/work/${work.slug}`} className="block w-min">
                <Plate
                  title={work.title}
                  artist={work.artist_display}
                  imageUrl={work.image_url}
                  whole
                  className="h-64 !max-w-none sm:h-80 lg:h-[26rem]"
                />
                <p className="display mt-4 truncate text-lg">{displayTitle(work.title)}</p>
                <p className="truncate text-sm text-[var(--color-muted)]">
                  {displayArtist(work.artist_display)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <p className="border-y rule py-5">
        {stats.works.toLocaleString()} works to log, {stats.on_view.toLocaleString()} of them on
        view now, at {venues.length.toLocaleString()} places.
      </p>

      {/* A chart rather than a sample. What a stranger needs from a landing page
          is evidence that somebody is using this, and six arbitrary works from
          the catalogue prove only that the catalogue exists. */}
      <section className="py-12">
        <div className="mb-5 flex items-baseline justify-between">
          <h2 className="section-title">{quiet ? "Works you may have seen" : `Popular ${chart.label}`}</h2>
          <Link href={quiet ? "/search" : "/popular"} className="text-sm text-[var(--color-muted)]">
            {quiet ? "the whole catalogue →" : "the whole chart →"}
          </Link>
        </div>
        <ul className="grid grid-cols-3 gap-x-4 gap-y-7 md:grid-cols-6 md:gap-x-6">
          {grid.map((work) => (
            <li key={work.id}>
              <Link href={`/work/${work.slug}`}>
                <Plate title={work.title} artist={work.artist_display} imageUrl={work.image_url} />
                <p className="mt-2.5 truncate text-sm">{displayTitle(work.title)}</p>
                <p className="truncate text-xs text-[var(--color-muted)]">
                  {displayArtist(work.artist_display)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-10 border-t rule py-12 md:grid-cols-2">
        <div>
          <h2 className="section-title mb-4">Where you can log</h2>
          <ul className="space-y-2">
            {venues.slice(0, 8).map((venue) => (
              <li key={venue.id}>
                <Link href={`/venue/${venue.slug}`}>
                  {venue.name}{" "}
                  <span className="text-[var(--color-muted)]">
                    · {worksHere(venue)} · {venue.city}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-[var(--color-muted)]">
            {venues.length > 8
              ? `And ${(venues.length - 8).toLocaleString()} more places. Look up the one you are in.`
              : "Look up the one you are in."}
          </p>
        </div>
        <div>
          <h2 className="section-title mb-4">On now</h2>
          <ul className="space-y-2">
            {exhibitions.map((exhibition) => (
              <li key={exhibition.id}>
                <Link href={`/exhibition/${exhibition.slug}`}>
                  {exhibition.title}{" "}
                  <span className="text-[var(--color-muted)]">· {exhibition.venue_name}</span>
                </Link>
              </li>
            ))}
            {exhibitions.length === 0 && (
              <li className="text-[var(--color-muted)]">Nothing listed yet.</li>
            )}
          </ul>
          <p className="mt-3 text-xs">
            <Link href="/exhibitions" className="text-[var(--color-muted)] underline">
              All exhibitions →
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}

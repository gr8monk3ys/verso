import Link from "next/link";
import { forTheFrontDoor, searchWorks, worksByTag, type WorkCard } from "@/lib/domain/works";
import { activeVenues } from "@/lib/domain/venues";
import { searchArtists } from "@/lib/domain/artists";
import { searchLists, searchPeople, searchReviews } from "@/lib/domain/search-store.mjs";
import { currentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { isInterested } from "@/lib/domain/social";
import { normalizeTag } from "@/lib/domain/sighting-store.mjs";
import { FollowInterest } from "@/components/FollowInterest";
import { Plate } from "@/components/Plate";
import { Stars } from "@/components/Stars";
import { displayArtist, displayTitle, pluralize } from "@/lib/format";

export const dynamic = "force-dynamic";

type Params = Promise<{ [key: string]: string | string[] | undefined }>;

export default async function SearchPage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q : "";
  const tag = typeof params.tag === "string" ? params.tag : "";
  const venueSlug = typeof params.venue === "string" ? params.venue : "";
  const onView = params.onview === "1";

  const venues = await activeVenues();
  const venue = venues.find((item) => item.slug === venueSlug);
  // The biggest few, and the one in use; the rest are reached from a work or a city's museum page.
  const filters = venues.filter((item, index) => index < 6 || item === venue);

  // Everything that is not the catalogue is searched once there is a real
  // query, and not while browsing a venue, a tag or what is on view.
  const everywhere = query.trim().length >= 2 && !tag && !venue && !onView;
  const artists = query.trim().length >= 2 ? await searchArtists(query) : [];
  const viewerId = everywhere ? ((await currentUser())?.id ?? null) : null;
  const store = everywhere ? await db() : null;
  const people = store ? await searchPeople(store, viewerId, query) : [];
  const lists = store ? await searchLists(store, viewerId, query) : [];
  const reviews = store ? await searchReviews(store, viewerId, query) : [];
  const tagKey = normalizeTag(tag);
  const tagViewer = tagKey ? await currentUser() : null;
  const found: WorkCard[] = tag
    ? await worksByTag(tag)
    : await searchWorks(query, { limit: 60, venueId: venue?.id ?? null, onViewOnly: onView });
  // Before anybody has asked for anything this is one press from the front page.
  const results = query.trim() || tag || venue || onView ? found : forTheFrontDoor(found);

  return (
    <div>
      <form className="flex gap-2" action="/search">
        <input
          name="q"
          defaultValue={query}
          placeholder="Title, artist, medium…"
          className="field"
          autoCapitalize="none"
          autoComplete="off"
        />
        {venueSlug && <input type="hidden" name="venue" value={venueSlug} />}
        <button className="btn btn-primary px-4">Search</button>
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <Link
          href={`/search${query ? `?q=${encodeURIComponent(query)}` : ""}`}
          className={venueSlug ? "text-[var(--color-muted)]" : "text-[var(--color-ink)]"}
        >
          All venues
        </Link>
        {filters.map((item) => (
          <Link
            key={item.id}
            href={`/search?venue=${item.slug}${query ? `&q=${encodeURIComponent(query)}` : ""}`}
            className={
              item.slug === venueSlug ? "text-[var(--color-ink)]" : "text-[var(--color-muted)]"
            }
          >
            {item.name}
          </Link>
        ))}
      </div>

      {tag && (
        <div className="mt-4 flex items-center justify-between gap-4">
          <p className="text-sm text-[var(--color-muted)]">
            Works tagged <span className="text-[var(--color-ink)]">{tag}</span>.
          </p>
          {tagViewer && tagKey && (
            <FollowInterest
              kind="tag"
              id={tagKey}
              followed={await isInterested(tagViewer.id, "tag", tagKey)}
              next="/search"
            />
          )}
        </div>
      )}

      {/* Artists first when the query looks like a person: searching "degas"
          should offer his 98 works as one destination, not ninety-eight rows. */}
      {artists.length > 0 && (
        <section className="mt-4">
          <h2 className="section-title mb-2">Artists</h2>
          <ul className="divide-y divide-[var(--color-line)] border-y rule">
            {artists.map((artist) => (
              <li key={artist.id}>
                <Link
                  href={`/artist/${artist.slug}`}
                  className="flex items-baseline justify-between py-2"
                >
                  <span className="display">{artist.display_name}</span>
                  <span className="text-xs text-[var(--color-muted)]">
                    {pluralize(artist.work_count, "work")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {people.length > 0 && (
        <section className="mt-4">
          <h2 className="section-title mb-2">People</h2>
          <ul className="divide-y divide-[var(--color-line)] border-y rule">
            {people.map((person) => (
              <li key={person.id}>
                <Link href={`/u/${person.handle}`} className="flex items-baseline justify-between gap-3 py-2">
                  <span className="display">{person.display_name}</span>
                  <span className="text-xs text-[var(--color-muted)]">@{person.handle}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {lists.length > 0 && (
        <section className="mt-4">
          <h2 className="section-title mb-2">Lists</h2>
          <ul className="divide-y divide-[var(--color-line)] border-y rule">
            {lists.map((list) => (
              <li key={list.id}>
                <Link
                  href={`/u/${list.handle}/list/${list.slug}`}
                  className="flex items-baseline justify-between gap-3 py-2"
                >
                  <span className="display">{list.title}</span>
                  <span className="shrink-0 text-xs text-[var(--color-muted)]">
                    {list.display_name} · {pluralize(list.item_count, "work")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {reviews.length > 0 && (
        <section className="mt-4">
          <h2 className="section-title mb-2">Reviews</h2>
          <ul className="divide-y divide-[var(--color-line)] border-y rule">
            {reviews.map((review) => (
              <li key={review.id}>
                <Link href={`/sighting/${review.id}`} className="block py-2">
                  <p className="line-clamp-2 text-sm">{review.review}</p>
                  <p className="mt-1 text-xs text-[var(--color-muted)]">
                    {review.display_name} on {displayTitle(review.work_title)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-4 caption">
        {results.length === 60 ? "First 60" : pluralize(results.length, "work")}
        {query && ` for “${query}”`}
      </p>

      {results.length === 0 ? (
        <div className="mt-6 slip p-6 text-center text-sm text-[var(--color-muted)]">
          <p>Nothing matched.</p>
          <p className="mt-2">
            If you saw it and it is not here,{" "}
            <Link
              href={`/capture/report${query ? `?title=${encodeURIComponent(query)}` : ""}`}
              className="underline"
            >
              add it and log it now
            </Link>
            .
          </p>
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-[var(--color-line)] border-y rule">
          {results.map((work) => (
            <li key={work.id}>
              <Link href={`/work/${work.slug}`} className="flex gap-3 py-3">
                <div className="w-14 shrink-0">
                  <Plate
                    title={work.title}
                    artist={work.artist_display}
                    imageUrl={work.image_url}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="display text-base leading-tight">{displayTitle(work.title)}</p>
                  <p className="truncate text-sm text-[var(--color-muted)]">
                    {displayArtist(work.artist_display)}
                    {work.date_display ? ` · ${work.date_display}` : ""}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[var(--color-muted)]">
                    {work.avg_rating != null && (
                      <Stars value={Math.round(work.avg_rating * 2)} />
                    )}
                    {work.venue_name && <span>{work.venue_name}</span>}
                    {work.location_label && <span>{work.location_label}</span>}
                    {work.sighting_count > 0 && (
                      <span>{pluralize(work.sighting_count, "sighting")}</span>
                    )}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import { NextResponse } from "next/server";
import { searchWorks } from "@/lib/domain/works";
import { venueBySlug, worksAt } from "@/lib/domain/venues";
import { displayArtist, displayTitle } from "@/lib/format";

/** Every work a phone keeps for one venue; the largest today is under 10,000. */
const OFFLINE_LIMIT = 20_000;

/**
 * Two jobs:
 *   ?q=…              type-ahead for the capture and search screens
 *   ?venue=slug&full  everything at a venue, cached in IndexedDB
 *                     so search still works in a basement (§9.1)
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q") ?? "";
  const venueSlug = url.searchParams.get("venue");
  const venue = venueSlug ? await venueBySlug(venueSlug) : undefined;

  if (url.searchParams.has("full")) {
    if (!venue) return NextResponse.json({ error: "unknown venue" }, { status: 404 });
    const works = await worksAt(venue.id, { limit: OFFLINE_LIMIT });
    return NextResponse.json(
      {
        venue: { id: venue.id, slug: venue.slug, name: venue.name },
        // Normalised here rather than in the capture screen, so the offline
        // copy in IndexedDB is already display-ready — the client never sees a
        // raw catalogue field. The haystack keeps the *original* strings as
        // well, so searching a work by its Chinese title still works in a
        // basement even though the card shows the English one.
        works: works.map((work) => ({
          id: work.id,
          slug: work.slug,
          title: displayTitle(work.title),
          artist: displayArtist(work.artist_display),
          date: work.date_display,
          gallery: work.location_label,
          haystack: `${work.title} ${work.artist_display}`.toLowerCase(),
        })),
      },
      // The catalogue changes slowly; the client also keeps its own copy.
      { headers: { "cache-control": "private, max-age=3600" } },
    );
  }

  const results = await searchWorks(query, {
    limit: Number(url.searchParams.get("limit") ?? 12),
    venueId: venue?.id ?? null,
    onViewOnly: url.searchParams.has("onview"),
  });

  return NextResponse.json({
    results: results.map((work) => ({
      id: work.id,
      slug: work.slug,
      title: displayTitle(work.title),
      artist: displayArtist(work.artist_display),
      date: work.date_display,
      venue: work.venue_name,
      gallery: work.location_label,
      image: work.image_url,
      avgRating: work.avg_rating,
      sightings: work.sighting_count,
    })),
  });
}

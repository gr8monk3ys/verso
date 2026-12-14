import "server-only";
import { PUBLIC_SIGHTINGS } from "@/lib/domain/sighting-store.mjs";
import { all, get } from "@/lib/db";

// starts_on / ends_on are TEXT dates ('YYYY-MM-DD'), so compare against a
// text-formatted "today" rather than a Postgres date.
const TODAY = "to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD')";

export type Venue = {
  id: number;
  slug: string;
  name: string;
  kind: string;
  city: string;
  country: string;
  lat: number | null;
  lon: number | null;
  url: string | null;
  wikidata_qid: string | null;
};

/** Venues with a catalogue. A venue with no works is a listing, not a place to log. */
export async function activeVenues() {
  return (
    await all<Venue & { work_count: number; sighting_count: number }>(
      `SELECT v.*,
            (SELECT COUNT(*) FROM displays d WHERE d.venue_id = v.id AND d.ended_on IS NULL) AS work_count,
            (SELECT COUNT(*) FROM ${PUBLIC_SIGHTINGS} s WHERE s.venue_id = v.id) AS sighting_count
       FROM venues v
      ORDER BY work_count DESC, v.name`,
    )
  ).filter((venue) => venue.work_count > 0);
}

export async function venueBySlug(slug: string) {
  return await get<Venue>("SELECT * FROM venues WHERE slug = ?", slug);
}

export async function venueById(id: number) {
  return await get<Venue>("SELECT * FROM venues WHERE id = ?", id);
}

export async function galleriesAt(venueId: number) {
  return await all<{ location_label: string; n: number }>(
    `SELECT location_label, COUNT(*) AS n
       FROM displays
      WHERE venue_id = ? AND ended_on IS NULL AND location_label IS NOT NULL
      GROUP BY location_label
      ORDER BY n DESC`,
    venueId,
  );
}

export async function topRatedAtVenue(venueId: number, limit = 12) {
  return await all<{
    id: number;
    slug: string;
    title: string;
    artist_display: string;
    date_display: string;
    image_url: string | null;
    avg_rating: number;
    n: number;
  }>(
    `SELECT w.id, w.slug, w.title, w.artist_display, w.date_display, w.image_url,
            AVG(s.rating) / 2.0 AS avg_rating, COUNT(s.rating) AS n
       FROM ${PUBLIC_SIGHTINGS} s
       JOIN works w ON w.id = s.work_id
      WHERE s.venue_id = ? AND s.rating IS NOT NULL
      GROUP BY w.id
     HAVING COUNT(s.rating) >= 2
      ORDER BY avg_rating DESC, n DESC
      LIMIT ?`,
    venueId,
    limit,
  );
}

export async function exhibitionsAt(venueId: number) {
  return await all<{
    id: number;
    slug: string;
    title: string;
    subtitle: string;
    starts_on: string | null;
    ends_on: string | null;
    work_count: number;
  }>(
    `SELECT e.*, (SELECT COUNT(*) FROM inclusions i WHERE i.exhibition_id = e.id) AS work_count
       FROM exhibitions e WHERE e.venue_id = ?
      ORDER BY COALESCE(e.ends_on, '9999') DESC`,
    venueId,
  );
}

export type ExhibitionRow = {
  id: number;
  slug: string;
  title: string;
  subtitle: string;
  starts_on: string | null;
  ends_on: string | null;
  venue_name: string;
  venue_slug: string;
  work_count: number;
};

const EXHIBITION_COLUMNS = `
  e.*, v.name AS venue_name, v.slug AS venue_slug,
  (SELECT COUNT(DISTINCT work_id) FROM
     (SELECT work_id FROM inclusions i WHERE i.exhibition_id = e.id
      UNION SELECT work_id FROM ${PUBLIC_SIGHTINGS} s
       WHERE s.exhibition_id = e.id)) AS work_count
`;

/**
 * Open today: started (or has no start, the museum's "Ongoing"), not yet ended.
 * Dated runs first, closing soonest — "see it before it goes" is the useful
 * ordering — and the permanent ongoing installations after.
 */
export async function currentExhibitions(limit = 10): Promise<ExhibitionRow[]> {
  return await all<ExhibitionRow>(
    `SELECT ${EXHIBITION_COLUMNS}
       FROM exhibitions e JOIN venues v ON v.id = e.venue_id
      WHERE (e.starts_on IS NULL OR e.starts_on <= ${TODAY})
        AND (e.ends_on IS NULL OR e.ends_on >= ${TODAY})
      ORDER BY e.ends_on IS NULL, e.ends_on, e.title LIMIT ?`,
    limit,
  );
}

/**
 * Shows open today at one venue — the choices the log form can honestly offer.
 * Only currently-open shows: a sighting logged today cannot have happened at a
 * show that has closed or not yet opened.
 */
export async function openExhibitionsAt(venueId: number): Promise<{ id: number; title: string }[]> {
  return await all<{ id: number; title: string }>(
    `SELECT e.id, e.title FROM exhibitions e
      WHERE e.venue_id = ?
        AND (e.starts_on IS NULL OR e.starts_on <= ${TODAY})
        AND (e.ends_on IS NULL OR e.ends_on >= ${TODAY})
      ORDER BY e.starts_on IS NULL, e.starts_on DESC, e.title`,
    venueId,
  );
}

/** Announced but not yet open, soonest first. */
export async function upcomingExhibitions(limit = 10): Promise<ExhibitionRow[]> {
  return await all<ExhibitionRow>(
    `SELECT ${EXHIBITION_COLUMNS}
       FROM exhibitions e JOIN venues v ON v.id = e.venue_id
      WHERE e.starts_on IS NOT NULL AND e.starts_on > ${TODAY}
      ORDER BY e.starts_on, e.title LIMIT ?`,
    limit,
  );
}

/** Ended, most recently closed first — the archive of shows people logged. */
export async function pastExhibitions(limit = 30): Promise<ExhibitionRow[]> {
  return await all<ExhibitionRow>(
    `SELECT ${EXHIBITION_COLUMNS}
       FROM exhibitions e JOIN venues v ON v.id = e.venue_id
      WHERE e.ends_on IS NOT NULL AND e.ends_on < ${TODAY}
      ORDER BY e.ends_on DESC, e.title LIMIT ?`,
    limit,
  );
}

export async function exhibitionBySlug(slug: string) {
  return await get<{
    id: number;
    slug: string;
    venue_id: number;
    title: string;
    subtitle: string;
    description: string;
    starts_on: string | null;
    ends_on: string | null;
    url: string | null;
    venue_name: string;
    venue_slug: string;
    venue_city: string;
  }>(
    `SELECT e.*, v.name AS venue_name, v.slug AS venue_slug, v.city AS venue_city
       FROM exhibitions e JOIN venues v ON v.id = e.venue_id
      WHERE e.slug = ?`,
    slug,
  );
}

/**
 * The works in a show: the curated list, plus the community-built one.
 *
 * Museums do not publish machine-readable object lists, so `inclusions` is
 * usually empty for a real exhibition — what exists instead is people logging
 * works *at* the show. Both count. A curated inclusion keeps its position; a
 * work known only from public sightings joins after, most-logged first. This is
 * the same bet the display table makes (§10.3): where the institution is
 * silent, the visitors are the record.
 */
export async function exhibitionWorks(exhibitionId: number) {
  return await all<{
    id: number;
    slug: string;
    title: string;
    artist_display: string;
    date_display: string;
    image_url: string | null;
    avg_rating: number | null;
    sighting_count: number;
    curated: number;
  }>(
    `SELECT w.id, w.slug, w.title, w.artist_display, w.date_display, w.image_url,
            (SELECT AVG(rating) / 2.0 FROM ${PUBLIC_SIGHTINGS} s
              WHERE s.work_id = w.id AND s.rating IS NOT NULL) AS avg_rating,
            (SELECT COUNT(*) FROM ${PUBLIC_SIGHTINGS} s
              WHERE s.work_id = w.id AND s.exhibition_id = ?) AS sighting_count,
            MAX(source.curated) AS curated,
            MIN(source.position) AS position
       FROM (SELECT work_id, position, 1 AS curated FROM inclusions WHERE exhibition_id = ?
             UNION ALL
             SELECT DISTINCT work_id, NULL::integer, 0 FROM ${PUBLIC_SIGHTINGS} s
              WHERE exhibition_id = ?) source
       JOIN works w ON w.id = source.work_id
      GROUP BY w.id
      ORDER BY curated DESC, position, sighting_count DESC, w.id`,
    exhibitionId,
    exhibitionId,
    exhibitionId,
  );
}

/** Roll-up for an exhibition page: how many people, how many works, how rated. */
export async function exhibitionSummary(exhibitionId: number) {
  return (await get<{ visitors: number; sightings: number; works_seen: number; avg_rating: number | null }>(
    `SELECT COUNT(DISTINCT user_id) AS visitors,
            COUNT(*) AS sightings,
            COUNT(DISTINCT work_id) AS works_seen,
            AVG(rating) / 2.0 AS avg_rating
       FROM ${PUBLIC_SIGHTINGS} s WHERE exhibition_id = ?`,
    exhibitionId,
  ))!;
}

/**
 * What is on the wall at this venue right now, best-attested first.
 * Institutional assertions outrank crowd ones (§10.3).
 */
export async function onViewAt(venueId: number, options: { limit?: number; offset?: number } = {}) {
  const { limit = 40, offset = 0 } = options;
  return await all<{
    id: number;
    slug: string;
    title: string;
    artist_display: string;
    date_display: string;
    image_url: string | null;
    location_label: string | null;
    source: string;
    confidence: number;
    last_seen_on: string | null;
  }>(
    `SELECT w.id, w.slug, w.title, w.artist_display, w.date_display, w.image_url,
            d.location_label, d.source, d.confidence, d.last_seen_on
       FROM displays d JOIN works w ON w.id = d.work_id
      WHERE d.venue_id = ? AND d.ended_on IS NULL
      ORDER BY (d.source = 'institutional') DESC, d.confidence DESC, w.title
      LIMIT ? OFFSET ?`,
    venueId,
    limit,
    offset,
  );
}

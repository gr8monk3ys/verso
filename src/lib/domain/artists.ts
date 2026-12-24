import "server-only";
import { PUBLIC_SIGHTINGS } from "@/lib/domain/sighting-store.mjs";
import { all, get } from "@/lib/db";
import { NOT_BLOCKED } from "@/lib/domain/sightings";
import { containsAll, searchTerms } from "@/lib/domain/search-store.mjs";
import type { WorkCard } from "@/lib/domain/works";

/**
 * Reading the artist tables. The tables themselves are derived — see
 * artist-store.mjs for how, and artist-identity.mjs for why an artist is not the
 * same thing as an `artist_display` string.
 */

export type Artist = {
  id: number;
  slug: string;
  qid: string | null;
  display_name: string;
  sort_name: string;
  ulan: string | null;
  birth_year: number | null;
  death_year: number | null;
  work_count: number;
};

export async function artistBySlug(slug: string): Promise<Artist | undefined> {
  return await get<Artist>("SELECT * FROM artists WHERE slug = ?", slug);
}

/**
 * The artists credited on a work.
 *
 * In practice one: resolution attributes a work to its primary maker, so "The
 * Little Fourteen-Year-Old Dancer" is Degas and not also the foundry that cast the
 * bronze. A foundry is a fabricator, and a page called "A.-A. Hébrard et Cie, 54
 * works" is noise in a diary even though it would interest a curator. Returns an
 * array because the schema permits co-credits and a second source may assert them.
 */
export async function artistsForWork(workId: number): Promise<Artist[]> {
  return await all<Artist>(
    `SELECT a.* FROM artists a
       JOIN work_artists wa ON wa.artist_id = a.id
      WHERE wa.work_id = ?
      ORDER BY a.id`,
    workId,
  );
}

export type ArtistWork = WorkCard & {
  /** The viewer's own rating, so the grid can show progress at a glance. */
  viewer_rating: number | null;
  log_count: number;
  location_label: string | null;
};

/**
 * An artist's works, most-logged first.
 *
 * Popularity rather than chronology because this doubles as the discovery surface
 * for an oeuvre — the point is "which of these do people stop at", and a date
 * ordering buries the famous one behind thirty studies.
 */
export async function worksByArtist(
  artistId: number,
  viewerId: number | null,
  options: { limit?: number; offset?: number } = {},
): Promise<ArtistWork[]> {
  // The largest oeuvre on view is 98 works, so a whole artist fits in one
  // page; the cap only exists so a future ingest cannot render ten thousand.
  const { limit = 200, offset = 0 } = options;
  return await all<ArtistWork>(
    `SELECT w.*,
            (SELECT COUNT(*) FROM ${PUBLIC_SIGHTINGS} s
              WHERE s.work_id = w.id) AS log_count,
            (SELECT s.rating FROM sightings s
              WHERE s.work_id = w.id AND s.user_id = ? AND s.rating IS NOT NULL
              ORDER BY s.seen_on DESC LIMIT 1) AS viewer_rating,
            (SELECT d.location_label FROM displays d
              WHERE d.work_id = w.id AND d.ended_on IS NULL LIMIT 1) AS location_label
       FROM works w
       JOIN work_artists wa ON wa.work_id = w.id
      WHERE wa.artist_id = ?
      ORDER BY log_count DESC, w.title
      LIMIT ? OFFSET ?`,
    viewerId ?? 0,
    artistId,
    limit,
    offset,
  );
}

/**
 * How far through this artist you are.
 *
 * The thing an art diary can offer that a film diary cannot: an oeuvre on one
 * museum's walls is finite and locatable, so "12 of 98" is a goal rather than
 * trivia. Counts distinct works, not sightings — seeing the same Degas four times
 * is four sightings and one work.
 */
export async function artistProgress(artistId: number, viewerId: number | null) {
  const total = (await get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM work_artists WHERE artist_id = ?",
    artistId,
  ))!.n;
  if (!viewerId) return { total, seen: 0 };

  const seen = (await get<{ n: number }>(
    `SELECT COUNT(DISTINCT s.work_id) AS n
       FROM sightings s JOIN work_artists wa ON wa.work_id = s.work_id
      WHERE wa.artist_id = ? AND s.user_id = ?`,
    artistId,
    viewerId,
  ))!.n;
  return { total, seen };
}

export type ArtistRatingSummary = {
  count: number;
  average: number | null;
  distribution: { stars: number; count: number }[];
};

/** Aggregate rating across everything the artist made, shaped like a work's. */
export async function artistRatingSummary(artistId: number): Promise<ArtistRatingSummary> {
  const rows = await all<{ rating: number; n: number }>(
    `SELECT s.rating, COUNT(*) AS n
       FROM ${PUBLIC_SIGHTINGS} s JOIN work_artists wa ON wa.work_id = s.work_id
      WHERE wa.artist_id = ? AND s.rating IS NOT NULL
      GROUP BY s.rating`,
    artistId,
  );
  const byRating = new Map(rows.map((row) => [row.rating, row.n]));
  const distribution = Array.from({ length: 10 }, (_, index) => ({
    stars: (index + 1) / 2,
    count: byRating.get(index + 1) ?? 0,
  }));
  const count = rows.reduce((sum, row) => sum + row.n, 0);
  const total = rows.reduce((sum, row) => sum + row.rating * row.n, 0);
  return { count, average: count ? total / count / 2 : null, distribution };
}

export type ArtistReview = {
  id: number;
  review: string;
  rating: number | null;
  seen_on: string | null;
  handle: string;
  display_name: string;
  work_title: string;
  work_slug: string;
  like_count: number;
};

/** Popular reviews across the artist's works — the film-page pattern, widened. */
export async function reviewsForArtist(
  artistId: number,
  limit = 6,
  viewerId: number | null = null,
): Promise<ArtistReview[]> {
  return await all<ArtistReview>(
    `SELECT s.id, s.review, s.rating, s.seen_on,
            u.handle, u.display_name,
            w.title AS work_title, w.slug AS work_slug,
            (SELECT COUNT(*) FROM likes l WHERE l.sighting_id = s.id) AS like_count
       FROM ${PUBLIC_SIGHTINGS} s
       JOIN work_artists wa ON wa.work_id = s.work_id
       JOIN works w ON w.id = s.work_id
       JOIN users u ON u.id = s.user_id
      WHERE wa.artist_id = ?
        AND s.review IS NOT NULL AND TRIM(s.review) <> ''
        AND ${NOT_BLOCKED}
      ORDER BY like_count DESC, s.created_at DESC
      LIMIT ?`,
    artistId,
    viewerId,
    viewerId,
    limit,
  );
}

/**
 * The browse index: every artist with more than one attributed work, A–Z by
 * sort name, paginated. The single-work tail (over half the table) is browsable
 * nowhere and findable everywhere — search still covers it — because a
 * thousand-row list of names with one object each is a phone book, not a
 * discovery surface.
 */
export async function browseArtists(options: { limit?: number; offset?: number } = {}) {
  const { limit = 120, offset = 0 } = options;
  return await all<Artist>(
    `SELECT * FROM artists
      WHERE work_count > 1
      ORDER BY sort_name, id
      LIMIT ? OFFSET ?`,
    limit,
    offset,
  );
}

export async function browseArtistCount(): Promise<number> {
  return (await get<{ n: number }>("SELECT COUNT(*) AS n FROM artists WHERE work_count > 1"))!.n;
}

/** The wall of names people actually come for: largest bodies of work first. */
export async function mostRepresentedArtists(limit = 12): Promise<Artist[]> {
  return await all<Artist>(
    "SELECT * FROM artists ORDER BY work_count DESC, sort_name LIMIT ?",
    limit,
  );
}

/** Artists matching a search term, for the catalogue search page. */
export async function searchArtists(query: string, limit = 5): Promise<Artist[]> {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  return await all<Artist>(
    `SELECT * FROM artists
      WHERE ${containsAll("display_name || ' ' || sort_name", terms)}
      ORDER BY work_count DESC
      LIMIT ?`,
    ...terms,
    limit,
  );
}

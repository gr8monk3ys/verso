import "server-only";
import { all, get } from "@/lib/db";
import { UNLISTED } from "@/lib/domain/sighting-store.mjs";

/**
 * `effective_date` — the date a sighting actually happened, falling back to
 * the day it was logged. Undated memories (§9.2) have neither, and are simply
 * excluded from anything time-shaped rather than being silently dated today.
 */
const EFFECTIVE = "COALESCE(s.seen_on, to_char(s.created_at::timestamp, 'YYYY-MM-DD'))";

/*
 * Count with COUNT, never SUM(CASE ...): over no rows SUM is null, and a member
 * who has just joined has no rows. Their own profile failed to open on it.
 */

/** Someone else's numbers leave out what they keep to themselves; the owner's are complete. */
const privacyFor = (userId: number, viewerId: number | null) =>
  viewerId === userId ? "" : `AND s.is_private = 0 AND NOT ${UNLISTED("s.work_id")}`;

export async function profileStats(userId: number, viewerId: number | null) {
  const privacy = privacyFor(userId, viewerId);

  const totals = (await get<{
    sightings: number;
    works: number;
    venues: number;
    days: number;
    rated: number;
    reviewed: number;
    avg_rating: number | null;
    first_seen: string | null;
    last_seen: string | null;
  }>(
    `SELECT COUNT(*) AS sightings,
            COUNT(DISTINCT s.work_id) AS works,
            COUNT(DISTINCT s.venue_id) AS venues,
            COUNT(DISTINCT ${EFFECTIVE}) AS days,
            COUNT(s.rating) AS rated,
            COUNT(NULLIF(trim(s.review), '')) AS reviewed,
            AVG(s.rating) / 2.0 AS avg_rating,
            MIN(s.seen_on) AS first_seen,
            MAX(s.seen_on) AS last_seen
       FROM sightings s WHERE s.user_id = ? ${privacy}`,
    userId,
  ))!;

  const ratingHistogram = await all<{ rating: number; n: number }>(
    `SELECT s.rating, COUNT(*) AS n FROM sightings s
      WHERE s.user_id = ? AND s.rating IS NOT NULL ${privacy}
      GROUP BY s.rating ORDER BY s.rating`,
    userId,
  );

  const byMonth = await all<{ month: string; n: number }>(
    `SELECT to_char(${EFFECTIVE}::timestamp, 'YYYY-MM') AS month, COUNT(*) AS n
       FROM sightings s
      WHERE s.user_id = ? AND ${EFFECTIVE} IS NOT NULL ${privacy}
      GROUP BY month ORDER BY month DESC LIMIT 18`,
    userId,
  );

  // Grouped by resolved artist, not by the raw `artist_display` string. Keyed on
  // the string, somebody who had seen four Degas bronzes and two pastels got
  // three separate rows — "Edgar Degas", "Edgar Degas|A.-A. Hébrard et Cie" and
  // "Edgar Degas|A. A. Hébrard" — none of which was their most-seen artist, and
  // one of which named a foundry. The join also drops the unattributed, which is
  // right: "Anonymous, 62% of the Met" is not somebody's favourite artist.
  const topArtists = await all<{
    id: number;
    slug: string;
    display_name: string;
    n: number;
    avg_rating: number | null;
  }>(
    `SELECT a.id, a.slug, a.display_name, COUNT(*) AS n, AVG(s.rating) / 2.0 AS avg_rating
       FROM sightings s
       JOIN work_artists wa ON wa.work_id = s.work_id
       JOIN artists a ON a.id = wa.artist_id
      WHERE s.user_id = ? ${privacy}
      GROUP BY a.id ORDER BY n DESC, a.sort_name LIMIT 8`,
    userId,
  );

  const topTags = await all<{ tag: string; n: number }>(
    `SELECT t.tag, COUNT(*) AS n
       FROM sighting_tags t JOIN sightings s ON s.id = t.sighting_id
      WHERE s.user_id = ? ${privacy}
      GROUP BY t.tag ORDER BY n DESC LIMIT 12`,
    userId,
  );

  const mostRevisited = await all<{
    slug: string;
    title: string;
    artist_display: string;
    n: number;
  }>(
    `SELECT w.slug, w.title, w.artist_display, COUNT(*) AS n
       FROM sightings s JOIN works w ON w.id = s.work_id
      WHERE s.user_id = ? ${privacy}
      GROUP BY w.id HAVING COUNT(*) > 1 ORDER BY n DESC LIMIT 6`,
    userId,
  );

  const venues = await all<{ name: string; slug: string; n: number }>(
    `SELECT v.name, v.slug, COUNT(*) AS n
       FROM sightings s JOIN venues v ON v.id = s.venue_id
      WHERE s.user_id = ? ${privacy}
      GROUP BY v.id ORDER BY n DESC`,
    userId,
  );

  return { totals, ratingHistogram, byMonth, topArtists, topTags, mostRevisited, venues };
}

/**
 * "Year in Art" (§8, V2) — the Wrapped mechanic, which is Letterboxd's single
 * most effective acquisition surface. Everything here has to be shareable in
 * one screenshot, so it is deliberately a handful of numbers and one list.
 */
export async function yearInArt(userId: number, year: number, viewerId: number | null) {
  const privacy = privacyFor(userId, viewerId);
  const range = [`${year}-01-01`, `${year}-12-31`];

  const totals = (await get<{
    sightings: number;
    works: number;
    venues: number;
    days: number;
    avg_rating: number | null;
    reviews: number;
  }>(
    `SELECT COUNT(*) AS sightings, COUNT(DISTINCT s.work_id) AS works,
            COUNT(DISTINCT s.venue_id) AS venues,
            COUNT(DISTINCT ${EFFECTIVE}) AS days,
            AVG(s.rating) / 2.0 AS avg_rating,
            COUNT(NULLIF(trim(s.review), '')) AS reviews
       FROM sightings s
      WHERE s.user_id = ? ${privacy} AND ${EFFECTIVE} BETWEEN ? AND ?`,
    userId,
    ...range,
  ))!;

  const byMonth = await all<{ month: string; n: number }>(
    `SELECT to_char(${EFFECTIVE}::timestamp, 'MM') AS month, COUNT(*) AS n
       FROM sightings s
      WHERE s.user_id = ? ${privacy} AND ${EFFECTIVE} BETWEEN ? AND ?
      GROUP BY month ORDER BY month`,
    userId,
    ...range,
  );

  const highestRated = await all<{
    slug: string;
    title: string;
    artist_display: string;
    rating: number;
    seen_on: string | null;
  }>(
    `SELECT w.slug, w.title, w.artist_display, s.rating, s.seen_on
       FROM sightings s JOIN works w ON w.id = s.work_id
      WHERE s.user_id = ? ${privacy} AND s.rating IS NOT NULL AND ${EFFECTIVE} BETWEEN ? AND ?
      ORDER BY s.rating DESC, ${EFFECTIVE} LIMIT 10`,
    userId,
    ...range,
  );

  // Artists seen this year and never before — the "you discovered" line.
  const newArtists = await all<{ artist_display: string; n: number }>(
    `SELECT w.artist_display, COUNT(*) AS n
       FROM sightings s JOIN works w ON w.id = s.work_id
      WHERE s.user_id = ? ${privacy} AND w.artist_display <> ''
        AND ${EFFECTIVE} BETWEEN ? AND ?
        AND w.artist_display NOT IN (
          SELECT w2.artist_display FROM sightings s2 JOIN works w2 ON w2.id = s2.work_id
           WHERE s2.user_id = ? AND COALESCE(s2.seen_on, to_char(s2.created_at::timestamp, 'YYYY-MM-DD')) < ?
        )
      GROUP BY w.artist_display ORDER BY n DESC LIMIT 8`,
    userId,
    ...range,
    userId,
    range[0],
  );

  const busiestDay = await get<{ day: string; n: number }>(
    `SELECT ${EFFECTIVE} AS day, COUNT(*) AS n
       FROM sightings s
      WHERE s.user_id = ? ${privacy} AND ${EFFECTIVE} BETWEEN ? AND ?
      GROUP BY day ORDER BY n DESC LIMIT 1`,
    userId,
    ...range,
  );

  const venues = await all<{ name: string; slug: string; n: number }>(
    `SELECT v.name, v.slug, COUNT(*) AS n
       FROM sightings s JOIN venues v ON v.id = s.venue_id
      WHERE s.user_id = ? ${privacy} AND ${EFFECTIVE} BETWEEN ? AND ?
      GROUP BY v.id ORDER BY n DESC LIMIT 5`,
    userId,
    ...range,
  );

  return { year, totals, byMonth, highestRated, newArtists, busiestDay, venues };
}

export async function loggedYears(userId: number, viewerId: number | null): Promise<number[]> {
  const privacy = privacyFor(userId, viewerId);
  return (
    await all<{ y: string }>(
      `SELECT DISTINCT to_char(${EFFECTIVE}::timestamp, 'YYYY') AS y
       FROM sightings s WHERE s.user_id = ? ${privacy} AND ${EFFECTIVE} IS NOT NULL
      ORDER BY y DESC`,
      userId,
    )
  )
    .map((row) => Number(row.y))
    .filter((year) => Number.isFinite(year));
}

/** Catalogue-wide numbers for the signed-out landing page. */
export async function catalogueStats() {
  return (await get<{
    works: number;
    venues: number;
    sightings: number;
    reviews: number;
    reconciled: number;
    on_view: number;
  }>(
    `SELECT (SELECT COUNT(*) FROM works) AS works,
            (SELECT COUNT(DISTINCT venue_id) FROM displays WHERE ended_on IS NULL) AS venues,
            (SELECT COUNT(*) FROM sightings) AS sightings,
            (SELECT COUNT(*) FROM sightings WHERE review IS NOT NULL AND trim(review) <> '') AS reviews,
            (SELECT COUNT(*) FROM works WHERE wikidata_qid IS NOT NULL) AS reconciled,
            (SELECT COUNT(*) FROM displays WHERE ended_on IS NULL) AS on_view`,
  ))!;
}

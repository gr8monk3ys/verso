import "server-only";
import { PUBLIC_SIGHTINGS, UNLISTED } from "@/lib/domain/sighting-store.mjs";
import { WORK_MATCH, ftsQuery } from "@/lib/domain/search-store.mjs";
import { all, get } from "@/lib/db";
import { currentDisplay } from "@/lib/domain/display.mjs";
import { db } from "@/lib/db";

export type Work = {
  id: number;
  slug: string;
  title: string;
  artist_display: string;
  artist_sort: string;
  date_display: string;
  date_begin: number | null;
  date_end: number | null;
  medium: string;
  dimensions: string;
  classification: string;
  culture: string;
  credit_line: string;
  home_venue_id: number | null;
  wikidata_qid: string | null;
  artist_qid: string | null;
  artist_ulan: string | null;
  catalogue_status: string;
  is_public_domain: number;
  image_url: string | null;
  image_credit: string | null;
  image_licence: string | null;
  source_name: string;
  source_url: string | null;
};

export type WorkCard = Work & {
  venue_name: string | null;
  venue_slug: string | null;
  location_label: string | null;
  avg_rating: number | null;
  sighting_count: number;
};

// The aggregates exclude private sightings, matching ratingSummary below. They
// used to count everything, which meant a rating logged in a private diary fed
// the stars on every search card, the catalogue API and the popular chart's
// ordering — and the search card could disagree with the work page it linked to,
// because the page's own summary was already filtering.
const CARD_COLUMNS = `
  w.*,
  v.name AS venue_name,
  v.slug AS venue_slug,
  d.location_label AS location_label,
  (SELECT AVG(rating) / 2.0 FROM ${PUBLIC_SIGHTINGS} s
    WHERE s.work_id = w.id AND s.rating IS NOT NULL) AS avg_rating,
  (SELECT COUNT(*) FROM ${PUBLIC_SIGHTINGS} s WHERE s.work_id = w.id) AS sighting_count
`;

const CARD_JOINS = `
  FROM works w
  LEFT JOIN displays d ON d.work_id = w.id AND d.ended_on IS NULL
  LEFT JOIN venues v ON v.id = COALESCE(d.venue_id, w.home_venue_id)
`;

export async function workBySlug(slug: string): Promise<WorkCard | undefined> {
  return await get<WorkCard>(`SELECT ${CARD_COLUMNS} ${CARD_JOINS} WHERE w.slug = ?`, slug);
}

/** Where a slug leads now, if the work it named was merged into another. */
export async function mergedWorkSlug(slug: string): Promise<string | undefined> {
  const row = await get<{ slug: string }>(
    "SELECT w.slug FROM work_redirects r JOIN works w ON w.id = r.work_id WHERE r.slug = ?",
    slug,
  );
  return row?.slug;
}

export async function workById(id: number): Promise<WorkCard | undefined> {
  return await get<WorkCard>(`SELECT ${CARD_COLUMNS} ${CARD_JOINS} WHERE w.id = ?`, id);
}

export async function worksByIds(ids: number[]): Promise<WorkCard[]> {
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  const rows = await all<WorkCard>(
    `SELECT ${CARD_COLUMNS} ${CARD_JOINS} WHERE w.id IN (${placeholders})`,
    ...ids,
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => byId.get(id)).filter(Boolean) as WorkCard[];
}

export type SearchOptions = {
  limit?: number;
  offset?: number;
  venueId?: number | null;
  onViewOnly?: boolean;
};

export async function searchWorks(query: string, options: SearchOptions = {}): Promise<WorkCard[]> {
  const { limit = 30, offset = 0, venueId = null, onViewOnly = false } = options;
  const match = ftsQuery(query);

  const filters: string[] = [`NOT ${UNLISTED("w.id")}`];
  const params: unknown[] = [];
  if (venueId) {
    filters.push("COALESCE(d.venue_id, w.home_venue_id) = ?");
    params.push(venueId);
  }
  if (onViewOnly) filters.push("d.id IS NOT NULL");
  const where = `AND ${filters.join(" AND ")}`;

  if (!match) {
    return await all<WorkCard>(
      `SELECT ${CARD_COLUMNS} ${CARD_JOINS}
        WHERE 1 = 1 ${where}
        ORDER BY sighting_count DESC, w.fame DESC, w.id
        LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset,
    );
  }

  // bm25 weights: a title hit beats an artist hit beats everything else.
  return await all<WorkCard>(
    `SELECT ${CARD_COLUMNS}, ts_rank('{0.1, 0.2, 0.4, 1.0}'::float4[], w.search_text, to_tsquery('simple', ?)) AS rank
     ${CARD_JOINS}
      WHERE ${WORK_MATCH} ${where}
      ORDER BY rank DESC, sighting_count DESC, w.fame DESC
      LIMIT ? OFFSET ?`,
    match,
    match,
    ...params,
    limit,
    offset,
  );
}

/**
 * What may hang on the pages people see before they have looked for anything:
 * the front page, the first screen after joining and the catalogue before a
 * search. Two famous full nudes, Courbet's L'Origine du monde and Goya's La
 * maja desnuda, are found by searching and on their own pages instead.
 */
const NOT_ON_THE_FRONT_DOOR = ["Q334138", "Q152867"];
export const forTheFrontDoor = <W extends WorkCard>(works: W[]) =>
  works.filter((work) => !NOT_ON_THE_FRONT_DOOR.includes(work.wikidata_qid ?? ""));

/**
 * Works carrying a tag, most-logged first.
 *
 * Only public sightings qualify a work for the tag page. Tagging is part of a
 * sighting, and a sighting marked private is private in its entirety — before
 * this lived here, the search page's inline query would list a work under
 * "wow" when the only person who tagged it had logged it privately, quietly
 * publishing an edited fragment of a private entry.
 */
export async function worksByTag(tag: string, limit = 60): Promise<WorkCard[]> {
  return await all<WorkCard>(
    `SELECT ${CARD_COLUMNS} ${CARD_JOINS}
      WHERE w.id IN (
        SELECT s.work_id FROM sighting_tags t
          JOIN ${PUBLIC_SIGHTINGS} s ON s.id = t.sighting_id
         WHERE t.tag = ?)
      ORDER BY sighting_count DESC, w.id
      LIMIT ?`,
    tag,
    limit,
  );
}

export type PopularWork = WorkCard & {
  /** Distinct people, not sightings — see below. */
  logger_count: number;
};

/** Windows the popular chart is willing to fall back through, widest last. */
const POPULAR_WINDOWS = [
  { key: "week", days: 7, label: "this week" },
  { key: "month", days: 30, label: "this month" },
  { key: "all", days: null, label: "all time" },
] as const;

export type PopularWindow = (typeof POPULAR_WINDOWS)[number]["key"];

/**
 * What people are actually stopping in front of.
 *
 * Ranked by **distinct loggers**, not by sightings. One person logging the same
 * bronze on six visits is a devoted regular, not a trend, and counting sightings
 * would let a single enthusiast set the front page. Distinct users is the
 * cheapest honest proxy for "many people independently found this worth
 * recording".
 *
 * Private diaries are excluded, and so are sightings marked private. A chart is
 * a publication; anything in it is being shown to strangers, and somebody who
 * set their diary to private did not agree to that. `created_at` rather than
 * `seen_on` is the clock, because the question is what is being logged now —
 * somebody logging a 2019 visit from memory today is this week's activity.
 */
export async function popularWorks(options: { days?: number | null; limit?: number } = {}) {
  const { days = 7, limit = 12 } = options;
  const window =
    days == null
      ? ""
      : `AND s.created_at >= to_char((now() AT TIME ZONE 'utc') - make_interval(days => ?), 'YYYY-MM-DD HH24:MI:SS')`;
  const params: unknown[] = days == null ? [] : [days];

  // Counted once over the sightings in the window and joined to the works that
  // have any, so the cost follows the logging, not the size of the catalogue.
  return await all<PopularWork>(
    `SELECT ${CARD_COLUMNS}, logged.logger_count
     ${CARD_JOINS}
       JOIN (SELECT s.work_id, COUNT(DISTINCT s.user_id) AS logger_count
               FROM ${PUBLIC_SIGHTINGS} s
              WHERE TRUE ${window}
              GROUP BY s.work_id) logged ON logged.work_id = w.id
      ORDER BY logged.logger_count DESC, avg_rating DESC, w.id
      LIMIT ?`,
    ...params,
    limit,
  );
}

/**
 * The chart, with the window it had to widen to in order to have one.
 *
 * A quiet week has nothing worth charting, and an empty front page is worse than
 * an older one — but silently showing all-time under a heading that says "this
 * week" is a lie the page would tell forever. So the window is returned
 * alongside the rows and the heading is written from it.
 *
 * A window qualifies only if the chart *discriminates*: enough rows to fill the
 * grid, and a leader that more than one person logged. Counting rows alone is
 * not enough, and produced exactly the failure it was meant to prevent — a full
 * screen of twenty-four works every one of which read "1 logger", ranked in the
 * end by whoever happened to give a five. That is a list of recent activity
 * wearing a chart's clothes.
 */
export async function popularChart(limit = 12): Promise<{
  window: PopularWindow;
  label: string;
  works: PopularWork[];
}> {
  for (const { key, days, label } of POPULAR_WINDOWS) {
    const works = await popularWorks({ days, limit });
    const ranks = works.length >= Math.min(limit, 6) && (works[0]?.logger_count ?? 0) >= 2;
    if (ranks || days == null) return { window: key, label, works };
  }
  return { window: "all", label: "all time", works: [] };
}

export async function countSearchWorks(query: string, options: SearchOptions = {}): Promise<number> {
  const match = ftsQuery(query);
  const venueId = options.venueId ?? null;
  if (!match) {
    return (await get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM works w
        WHERE NOT ${UNLISTED("w.id")} AND (? IS NULL OR w.home_venue_id = ?)`,
      venueId,
      venueId,
    ))!.n;
  }
  return (await get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM works w
      WHERE ${WORK_MATCH} AND NOT ${UNLISTED("w.id")} AND (? IS NULL OR w.home_venue_id = ?)`,
    match,
    venueId,
    venueId,
  ))!.n;
}

export type RatingSummary = {
  count: number;
  average: number | null;
  distribution: { stars: number; count: number }[];
};

/** Aggregate rating for a public Work page (V1). */
export async function ratingSummary(workId: number): Promise<RatingSummary> {
  const rows = await all<{ rating: number; n: number }>(
    `SELECT rating, COUNT(*) AS n FROM ${PUBLIC_SIGHTINGS} s
      WHERE work_id = ? AND rating IS NOT NULL
      GROUP BY rating`,
    workId,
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

export async function whereIsIt(workId: number) {
  return (await currentDisplay(await db(), workId)) as
    | {
        id: number;
        venue_id: number;
        venue_name: string;
        venue_slug: string;
        venue_city: string;
        location_label: string | null;
        source: string;
        confidence: number;
        last_seen_on: string | null;
        sighting_count: number;
      }
    | null;
}

export async function relatedWorks(work: Work, limit = 6): Promise<WorkCard[]> {
  // Same artist first, then the same room — which is how people actually
  // encounter the next thing.
  const sameArtist = work.artist_display
    ? await all<WorkCard>(
        `SELECT ${CARD_COLUMNS} ${CARD_JOINS}
          WHERE w.artist_display = ? AND w.id <> ? AND NOT ${UNLISTED("w.id")}
          ORDER BY sighting_count DESC LIMIT ?`,
        work.artist_display,
        work.id,
        limit,
      )
    : [];
  if (sameArtist.length >= limit) return sameArtist;

  const neighbours = await all<WorkCard>(
    `SELECT ${CARD_COLUMNS} ${CARD_JOINS}
      WHERE d.location_label = (
              SELECT location_label FROM displays
               WHERE work_id = ? AND ended_on IS NULL LIMIT 1)
        AND w.id <> ? AND NOT ${UNLISTED("w.id")}
      ORDER BY sighting_count DESC LIMIT ?`,
    work.id,
    work.id,
    limit - sameArtist.length,
  );
  const seen = new Set(sameArtist.map((w) => w.id));
  return [...sameArtist, ...neighbours.filter((w) => !seen.has(w.id))];
}

export async function topTagsForWork(workId: number, limit = 8) {
  return await all<{ tag: string; n: number }>(
    `SELECT t.tag, COUNT(*) AS n
       FROM sighting_tags t
       JOIN ${PUBLIC_SIGHTINGS} s ON s.id = t.sighting_id
      WHERE s.work_id = ?
      GROUP BY t.tag ORDER BY n DESC LIMIT ?`,
    workId,
    limit,
  );
}

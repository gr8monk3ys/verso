/**
 * Which works are at which venue.
 *
 * A work is where it was last seen on the wall, and otherwise at the museum
 * that keeps it. Only the first is a claim that you can go and see it, so the
 * two are never added up under "on view".
 *
 * Plain JS taking a database handle, so the tests run the queries the pages run.
 */
import { PUBLIC_SIGHTINGS, UNLISTED } from "./sighting-store.mjs";

/** Every work with the venue it is at: `on_view` is 1 when a display says so. */
const WORK_PLACES = `(
  SELECT w.id AS work_id, COALESCE(d.venue_id, w.home_venue_id) AS venue_id,
         CASE WHEN d.id IS NULL THEN 0 ELSE 1 END AS on_view,
         d.location_label, d.source, d.confidence, d.last_seen_on
    FROM works w LEFT JOIN displays d ON d.work_id = w.id AND d.ended_on IS NULL
   WHERE NOT ${UNLISTED("w.id")}
)`;

/** Venues that have works, most works first. A venue with none is a listing, not a place to log. */
export async function venuesWithWorks(db) {
  return await db
    .prepare(
      `SELECT v.*, here.works_here, here.work_count,
              COALESCE(logged.sightings, 0) AS sighting_count
         FROM venues v
         JOIN (SELECT venue_id, COUNT(*) AS works_here, SUM(on_view) AS work_count
                 FROM ${WORK_PLACES} p GROUP BY venue_id) here ON here.venue_id = v.id
         -- Counted once for every venue: counting inside each row reads every member's diary for every venue.
         LEFT JOIN (SELECT venue_id, COUNT(*) AS sightings
                      FROM ${PUBLIC_SIGHTINGS} s GROUP BY venue_id) logged ON logged.venue_id = v.id
        ORDER BY here.works_here DESC, v.name`,
    )
    .all();
}

/** The works at a venue: on the wall first, best-attested before the rest, then the best known. */
export async function worksAt(db, venueId, { limit = 40, offset = 0 } = {}) {
  return await db
    .prepare(
      `SELECT w.id, w.slug, w.title, w.artist_display, w.date_display, w.image_url,
              p.on_view, p.location_label, p.source, p.confidence, p.last_seen_on
         FROM ${WORK_PLACES} p JOIN works w ON w.id = p.work_id
        WHERE p.venue_id = ?
        ORDER BY p.on_view DESC, (p.source = 'institutional') DESC NULLS LAST, p.confidence DESC NULLS LAST,
                 w.fame DESC, w.title
        LIMIT ? OFFSET ?`,
    )
    .all(venueId, limit, offset);
}

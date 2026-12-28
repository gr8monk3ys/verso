/**
 * A diary going out and coming back in (§8, G1).
 *
 * Both directions live here, in plain JS, so the tests can send a diary out of
 * one account and into another against an in-memory database and compare.
 */

import { z } from "zod";
import { isRealTime } from "./dates.mjs";
import { hasLink, reportVolume } from "./screening.mjs";
import { keptReview, setTags, workFor } from "./sighting-store.mjs";

export const EXPORT_FORMAT = "verso-export/1";

// Under the 4.5 MB a hosted function accepts in one request, with room for the form around the file.
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;
export const IMPORT_TOO_LARGE = "That file is over 4 MB, more than one import can take.";

export async function exportRows(db, userId) {
  return db
    .prepare(
      `SELECT s.id AS sighting_id, s.seen_on, s.date_precision, s.created_at AS logged_at,
              w.title, w.artist_display AS artist, w.date_display, w.medium,
              v.name AS venue, e.title AS exhibition,
              s.rating / 2.0 AS rating_out_of_5, s.review, s.private_note,
              (SELECT string_agg(t.tag::text, ' ') FROM sighting_tags t WHERE t.sighting_id = s.id) AS tags,
              s.encounter, s.source, s.is_private,
              w.wikidata_qid,
              (SELECT value FROM work_identifiers i WHERE i.work_id = w.id AND i.scheme = 'met_object_id') AS met_object_id,
              (SELECT value FROM work_identifiers i WHERE i.work_id = w.id AND i.scheme LIKE '%_accession') AS accession_number,
              w.slug AS verso_work_slug
         FROM sightings s
         JOIN works w ON w.id = s.work_id
         LEFT JOIN venues v ON v.id = s.venue_id
         LEFT JOIN exhibitions e ON e.id = s.exhibition_id
        WHERE s.user_id = ?
        ORDER BY COALESCE(s.seen_on, to_char(s.created_at::timestamp, 'YYYY-MM-DD')), s.id`,
    )
    .all(userId);
}

// Postgres text cannot hold a NUL, so a string with one is refused here and not by the insert.
const string = (max) => z.string().max(max).refine((value) => !value.includes("\0"));
const text = (max) => string(max).nullable().optional();

const loggedAt = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  .refine(isRealTime)
  // A sighting logged in the future would sit at the top of every feed until then.
  .refine((value) => value <= new Date().toISOString().replace("T", " ").slice(0, 19));

// Only what an import reads; the other columns of an export are for its reader.
const fileSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  user: z.object({ handle: string(64).min(1) }),
  sightings: z
    .array(
      z.object({
        sighting_id: z.number().int().positive(),
        seen_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealTime).nullable(),
        date_precision: z.enum(["day", "month", "year", "unknown"]),
        logged_at: loggedAt,
        title: string(2000),
        artist: text(2000),
        venue: text(500),
        exhibition: text(500),
        // Half stars; the database may hand a quotient back as text.
        rating_out_of_5: z.union([z.null(), z.coerce.number().min(0.5).max(5).multipleOf(0.5)]),
        review: text(20000),
        private_note: text(20000),
        tags: text(2000),
        encounter: z.enum(["original", "reproduction"]),
        is_private: z.union([z.literal(0), z.literal(1), z.boolean()]),
        wikidata_qid: text(32),
        met_object_id: text(64),
        verso_work_slug: string(300),
      }),
    )
    .max(20_000),
});

/** The work a row of an export names: by its address here, then by what it was reconciled against. */
const FIND_WORK = `SELECT COALESCE(
    (SELECT id FROM works WHERE slug = ?),
    (SELECT work_id FROM work_redirects WHERE slug = ?),
    (SELECT min(id) FROM works WHERE wikidata_qid = ? HAVING count(*) = 1),
    (SELECT min(work_id) FROM work_identifiers
      WHERE scheme = 'met_object_id' AND value = ? HAVING count(*) = 1)) AS id`;

/**
 * Add the sightings of an export file to a member's diary.
 *
 * An imported sighting is a record of the past. It keeps the time it was
 * first logged, tells no watcher, and is no evidence of where a work hangs
 * today, so it is written directly and not through createSighting.
 *
 * Importing adds only what the diary lacks. A sighting is the same one when
 * it is of the same work, logged at the same second and seen on the same day,
 * so a file imported twice, a member's own export, and a diary that went to
 * another account and came back all add nothing. Two such sightings in a file
 * (a double tap synced in one second) are two sightings: the diary ends up
 * with as many as the file has.
 *
 * Returns { added, already, unknown } or { error }; a file that is refused
 * writes nothing.
 */
export async function importSightings(db, userId, file) {
  const parsed = fileSchema.safeParse(file);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? ` (${issue.path.join(".")})` : "";
    return { error: `That is not a Verso JSON export${where}.` };
  }
  const { user, sightings } = parsed.data;

  // shortcut: one insert per sighting; batch the rows if imports of several thousand are slow on the hosted database.
  return db.transaction(async (tx) => {
    const findWork = tx.prepare(FIND_WORK);
    // A name is only an address when one venue, or one exhibition there, carries it.
    const findVenue = tx.prepare("SELECT min(id) AS id FROM venues WHERE name = ? HAVING count(*) = 1");
    const findExhibition = tx.prepare(
      `SELECT min(id) AS id FROM exhibitions
        WHERE title = ? AND (?::integer IS NULL OR venue_id = ?) HAVING count(*) = 1`,
    );
    const insert = tx.prepare(
      `INSERT INTO sightings (client_uuid, user_id, work_id, venue_id, exhibition_id, seen_on,
                              date_precision, rating, review, private_note, source, encounter,
                              is_private, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,'import',?,?,?,?)
       ON CONFLICT (user_id, client_uuid) WHERE client_uuid IS NOT NULL DO NOTHING
       RETURNING id`,
    );

    const countSame = tx.prepare(
      `SELECT count(*)::integer AS n FROM sightings
        WHERE user_id = ? AND work_id = ? AND created_at = ? AND seen_on IS NOT DISTINCT FROM ?`,
    );

    const works = new Map();
    const venues = new Map();
    const had = new Map(); // how many of the same sighting the diary held before this import
    const met = new Map(); // and how many of them the file has shown so far
    const result = { added: 0, already: 0, unknown: [] };
    // Imported reviews keep their old dates, so the day's count cannot see them: they are counted here.
    const linked = { posts: 0, last: null };
    for (const row of sightings) {
      const key = `${row.verso_work_slug}\n${row.wikidata_qid ?? ""}\n${row.met_object_id ?? ""}`;
      if (!works.has(key)) {
        const found = await findWork.get(
          row.verso_work_slug,
          row.verso_work_slug,
          row.wikidata_qid ?? null,
          row.met_object_id ?? null,
        );
        works.set(key, (await workFor(tx, userId, found?.id)) ?? null);
      }
      const workId = works.get(key);
      if (workId == null) {
        result.unknown.push({ title: row.title, artist: row.artist ?? "" });
        continue;
      }

      const same = `${workId}\n${row.logged_at}\n${row.seen_on}`;
      if (!had.has(same)) {
        had.set(same, (await countSame.get(userId, workId, row.logged_at, row.seen_on)).n);
      }
      met.set(same, (met.get(same) ?? 0) + 1);
      if (met.get(same) <= had.get(same)) {
        result.already += 1;
        continue;
      }

      let venueId = null;
      if (row.venue) {
        if (!venues.has(row.venue)) venues.set(row.venue, (await findVenue.get(row.venue))?.id ?? null);
        venueId = venues.get(row.venue);
      }
      const exhibitionId = row.exhibition
        ? ((await findExhibition.get(row.exhibition, venueId, venueId))?.id ?? null)
        : null;

      const created = await insert.get(
        // Two imports of one file arriving together cannot both write a row.
        `import:${user.handle}:${row.sighting_id}:${row.logged_at}`,
        userId,
        workId,
        venueId,
        exhibitionId,
        row.seen_on,
        row.date_precision,
        row.rating_out_of_5 == null ? null : row.rating_out_of_5 * 2,
        keptReview(row.review),
        row.private_note?.trim() || null,
        row.encounter,
        row.is_private ? 1 : 0,
        row.logged_at,
        row.logged_at,
      );
      if (!created) {
        result.already += 1;
        continue;
      }
      result.added += 1;
      if (row.tags) await setTags(tx, created.id, row.tags.split(" "));
      if (!row.is_private && hasLink(row.review)) {
        linked.posts += 1;
        linked.last = created.id;
      }
    }
    if (linked.last) {
      await reportVolume(tx, {
        userId,
        subjectType: "sighting",
        subjectId: linked.last,
        posts: linked.posts,
        within: "one import",
      });
    }
    return result;
  });
}

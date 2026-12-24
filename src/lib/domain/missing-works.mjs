/**
 * A work the catalogue does not have.
 *
 * Someone standing in front of it can log it at once: the work is made from
 * what they typed and the sighting is theirs like any other. What they typed is
 * not the catalogue, though, so until staff have checked it, and for good if
 * staff refuse it, the work and every sighting of it are left out of what other
 * people see (UNLISTED in sighting-store.mjs). Staff add it, say which work it
 * already is, or refuse it.
 */
import { slugify } from "../text.mjs";
import { mergeWork } from "./reconciliation.mjs";
import { ftsQuery, WORK_MATCH } from "./search-store.mjs";
import { UNLISTED } from "./sighting-store.mjs";

const NOW = "to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')";

/** One line of typed text: no control characters (Postgres refuses a NUL), single spaces. */
const line = (value, max) =>
  String(value ?? "").replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, max);

const lastWord = (text) => text.split(" ").at(-1) ?? "";

/** An address nothing uses, not even as the old address of a merged work. */
async function freeSlug(db, wanted) {
  const taken = db.prepare("SELECT 1 FROM works WHERE slug = ? UNION ALL SELECT 1 FROM work_redirects WHERE slug = ?");
  let slug = wanted;
  for (let n = 2; await taken.get(slug, slug); n++) slug = `${wanted}-${n}`;
  return slug;
}

/**
 * @param {any} db
 * @param {{userId: number, title: string, artist?: string, date?: string, venueId?: number | null, location?: string, note?: string}} input
 * @returns {Promise<{id: number, slug: string} | undefined>} undefined without a title
 */
export async function addMissingWork(db, input) {
  const title = line(input.title, 300);
  const artist = line(input.artist, 300);
  if (!title) return undefined;
  return db.transaction(async (tx) => {
    const work = await tx
      .prepare(
        `INSERT INTO works (slug, title, artist_display, date_display, home_venue_id, source_name)
         VALUES (?,?,?,?, (SELECT id FROM venues WHERE id = ?), 'member') RETURNING id, slug`,
      )
      .get(
        await freeSlug(tx, slugify(`${title} ${lastWord(artist)}`)),
        title,
        artist,
        line(input.date, 80),
        input.venueId ?? null,
      );
    await tx
      .prepare(
        `INSERT INTO work_requests (user_id, venue_id, title, artist, location, note, work_id)
         VALUES (?, (SELECT id FROM venues WHERE id = ?), ?,?,?,?,?)`,
      )
      .run(input.userId, input.venueId ?? null, title, artist, line(input.location, 120), line(input.note, 1000), work.id);
    return work;
  });
}

/**
 * Who added a work the catalogue has not taken in, and where that stands.
 *
 * @param {any} db
 * @param {number} workId
 * @returns {Promise<{user_id: number | null, status: "open" | "rejected"} | undefined>} undefined for a work anyone may see
 */
export async function missingWork(db, workId) {
  return (
    (await db.prepare("SELECT user_id, status FROM work_requests WHERE work_id = ? AND status <> 'added'").get(workId)) ??
    undefined
  );
}

/**
 * Works in the catalogue that may be the one somebody is about to add.
 *
 * @param {any} db
 * @param {{title: string, artist?: string}} typed
 * @returns {Promise<{id: number, slug: string, title: string, artist_display: string, date_display: string, image_url: string | null}[]>}
 */
export async function similarWorks(db, { title, artist = "" }) {
  const match = ftsQuery(`${line(title, 300)} ${lastWord(line(artist, 300))}`);
  if (!match) return [];
  return db
    .prepare(
      `SELECT w.id, w.slug, w.title, w.artist_display, w.date_display, w.image_url
         FROM works w
        WHERE ${WORK_MATCH} AND NOT ${UNLISTED("w.id")}
        ORDER BY ts_rank('{0.1, 0.2, 0.4, 1.0}'::float4[], w.search_text, to_tsquery('simple', ?)) DESC,
                 w.fame DESC, w.id
        LIMIT 5`,
    )
    .all(match, match);
}

/** The work an address or a pasted link names, following a merge; only one everybody can see. */
async function listedWork(db, address) {
  const slug = String(address ?? "").trim().replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").at(-1);
  return db
    .prepare(
      `SELECT w.id, w.title FROM works w
        WHERE w.id = COALESCE((SELECT id FROM works WHERE slug = ?), (SELECT work_id FROM work_redirects WHERE slug = ?))
          AND NOT ${UNLISTED("w.id")}`,
    )
    .get(slug, slug);
}

/**
 * Staff decide what a missing work is, once: add it (correcting what was
 * typed), say which work it already is, or refuse it. The member is told.
 *
 * @param {any} db
 * @param {number} requestId
 * @param {{decision: "add" | "same" | "refuse", title?: string, artist?: string, sameAs?: string}} answer
 * @returns {Promise<{slug: string | null} | {error: string}>}
 */
export async function settleMissingWork(db, requestId, { decision, title, artist, sameAs }) {
  return db.transaction(async (tx) => {
    const request = await tx
      .prepare(
        `SELECT q.id, q.user_id, q.title, q.work_id, w.slug, w.title AS work_title, w.artist_display
           FROM work_requests q LEFT JOIN works w ON w.id = q.work_id
          WHERE q.id = ? AND q.status = 'open' FOR UPDATE OF q`,
      )
      .get(requestId);
    if (!request) return { error: "Somebody has already settled this one." };

    const finish = async (status, slug, body) => {
      await tx.prepare("UPDATE work_requests SET status = ? WHERE id = ?").run(status, request.id);
      if (request.user_id) {
        await tx
          .prepare("INSERT INTO notifications (user_id, kind, body, href) VALUES (?, 'missing_work', ?, ?)")
          .run(request.user_id, body, slug && `/work/${slug}`);
      }
      return { slug };
    };

    if (decision === "same") {
      const known = await listedWork(tx, sameAs);
      if (!known) return { error: "There is no work at that address." };
      const slug = request.work_id
        ? (await mergeWork(tx, request.work_id, known.id)).into.slug
        : (await tx.prepare("SELECT slug FROM works WHERE id = ?").get(known.id)).slug;
      return finish("added", slug, `${request.title} was already in the catalogue as ${known.title}. What you logged is there now.`);
    }
    if (decision === "refuse") {
      return finish(
        "rejected",
        request.slug ?? null,
        `We could not add ${request.title} to the catalogue. It stays in your diary, where only you can see it.`,
      );
    }

    const name = line(title, 300) || request.work_title || request.title;
    if (request.work_id) {
      const maker = artist === undefined ? request.artist_display : line(artist, 300);
      await tx
        .prepare(`UPDATE works SET title = ?, artist_display = ?, updated_at = ${NOW} WHERE id = ?`)
        .run(name, maker, request.work_id);
      // On the artist's page now, where the name says without doubt whose it is;
      // buildArtists settles the rest the next time the catalogue is built.
      await tx
        .prepare(
          `WITH linked AS (
             INSERT INTO work_artists (work_id, artist_id)
             SELECT ?, min(id) FROM artists WHERE display_name = ? HAVING count(*) = 1
             ON CONFLICT DO NOTHING RETURNING artist_id)
           UPDATE artists SET work_count = work_count + 1 WHERE id IN (SELECT artist_id FROM linked)`,
        )
        .run(request.work_id, maker);
    }
    return finish("added", request.slug ?? null, `${name} is in the catalogue now. Thank you for adding it.`);
  });
}

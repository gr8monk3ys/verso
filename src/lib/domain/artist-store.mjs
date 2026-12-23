/**
 * Materialising the artist tables.
 *
 * The resolution itself is a pure function next door in artist-identity.mjs; this
 * is the part that touches the database. Kept separate so the rule can be tested
 * without a schema and this can be tested without re-deciding the rule — the same
 * split as sighting-store.mjs.
 *
 * Rebuilt rather than incrementally updated. Artists are derived entirely from
 * `works`, so the cheapest correct thing after any catalogue change is to throw
 * the derivation away and redo it: 10,000 rows resolve in well under a second, and
 * an incremental path would need to handle a work's attribution changing, which is
 * exactly the case that would be got wrong and never noticed.
 *
 * Slugs must survive a rebuild, because they are URLs. They are derived from the
 * name, and collisions are broken by the Q-number rather than by a counter — a
 * counter depends on insertion order, so two artists sharing a name would swap
 * URLs on a rebuild and every link to either would silently point at the other.
 */

import { insertMany, takeIds } from "../db/bulk.mjs";
import { slugify } from "../text.mjs";
import { normalizeName, resolveArtists, ulanId } from "./artist-identity.mjs";
import { UNLISTED } from "./sighting-store.mjs";

/**
 * @param {any} db
 * @param {{dates?: Record<string, {born: number|null, died: number|null}>}} [enrichment]
 *   Life dates keyed by QID — the checked-in sidecar from
 *   scripts/ingest/artist-dates.mjs. A sidecar because this table is derived:
 *   the rebuild below throws every row away, so enrichment written directly to
 *   the table would survive exactly until the next catalogue change.
 * @returns {Promise<{artists: number, works: number, joined: number, refused: string[]}>}
 */
export async function buildArtists(db, { dates = {} } = {}) {
  const rows = await db
    .prepare(
      `SELECT id, artist_display, artist_qid, artist_ulan
         FROM works
        WHERE TRIM(artist_display) <> '' AND NOT ${UNLISTED("works.id")}
        ORDER BY id`,
    )
    .all();

  const { artists, joined, refused } = resolveArtists(rows);

  // Deterministic order so a rebuild assigns the same slug to the same artist.
  const ordered = [...artists].sort((a, b) => a.key.localeCompare(b.key));
  const taken = new Set();
  const ids = await takeIds(db, "artists", ordered.length);
  const artistRows = [];
  const links = [];

  for (const [at, artist] of ordered.entries()) {
    let slug = slugify(artist.displayName || "unattributed");
    if (taken.has(slug)) {
      // The Q-number, not a counter: stable across rebuilds and across machines.
      slug = artist.qid
        ? `${slug}-${artist.qid.toLowerCase()}`
        : `${slug}-${normalizeName(artist.displayName).replace(/\s+/g, "-").slice(0, 12)}`;
      let attempt = 2;
      while (taken.has(slug)) slug = `${slug}-${attempt++}`;
    }
    taken.add(slug);

    const lifeDates = artist.qid ? dates[artist.qid] : undefined;
    artistRows.push({
      id: ids[at],
      slug,
      qid: artist.qid ?? null,
      display_name: artist.displayName,
      sort_name: sortName(artist.displayName),
      ulan: ulanId(artist.ulan) ?? null,
      birth_year: lifeDates?.born ?? null,
      death_year: lifeDates?.died ?? null,
      work_count: artist.workIds.length,
    });
    for (const workId of artist.workIds) links.push({ work_id: workId, artist_id: ids[at] });
  }

  // One transaction, so nobody reads the site between the delete and the rows.
  await db.transaction(async (tx) => {
    // ON DELETE CASCADE clears work_artists with it.
    await tx.exec("DELETE FROM artists");
    await insertMany(tx, "artists", artistRows);
    await insertMany(tx, "work_artists", links, "ON CONFLICT DO NOTHING");
  });

  return {
    artists: artists.length,
    works: artists.reduce((total, artist) => total + artist.workIds.length, 0),
    joined,
    refused,
  };
}

/**
 * "Edgar Degas" → "degas edgar", so an A–Z index reads like a museum label.
 * Naive on purpose: it is a sort key, not a claim about which part is the family
 * name, and it is never shown.
 */
export function sortName(displayName) {
  const parts = normalizeName(displayName).split(" ").filter(Boolean);
  if (parts.length < 2) return parts.join(" ");
  return [parts[parts.length - 1], ...parts.slice(0, -1)].join(" ");
}

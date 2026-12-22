/**
 * Loading the catalogue: venues, works, where they hang, and their pictures.
 * Used by scripts/db.mjs and by the tests; takes a database handle.
 */

import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { slugify } from "../../src/lib/text.mjs";

export async function* readNdjsonGz(filePath) {
  const lines = createInterface({
    input: createReadStream(filePath).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const line of lines) if (line.trim()) yield JSON.parse(line);
}

/**
 * Add or refresh venues. One that is already here under another slug, known by
 * its Q-number, keeps the name and slug it has: a slug is an address.
 */
export async function seedVenues(db, venues) {
  const known = db.prepare("SELECT 1 FROM venues WHERE wikidata_qid = ? AND slug <> ?");
  const insert = db.prepare(`
    INSERT INTO venues (slug, name, kind, city, country, lat, lon, url, wikidata_qid)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      name = excluded.name, kind = excluded.kind, city = excluded.city,
      country = excluded.country, lat = excluded.lat, lon = excluded.lon,
      url = excluded.url, wikidata_qid = excluded.wikidata_qid
  `);
  await db.transaction(async () => {
    for (const v of venues) {
      if (v.wikidata_qid && (await known.get(v.wikidata_qid, v.slug))) continue;
      await insert.run(v.slug, v.name, v.kind, v.city, v.country, v.lat ?? null,
        v.lon ?? null, v.url ?? null, v.wikidata_qid ?? null);
    }
  });
  return venues.length;
}

function artistTail(artistDisplay) {
  const parts = String(artistDisplay ?? "").split(/\s+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

const SOURCE_NAMES = {
  met: "The Metropolitan Museum of Art (Open Access, CC0)",
  aic: "Art Institute of Chicago (CC0 metadata)",
  wikidata: "Wikidata (CC0)",
};

/**
 * Load records into the catalogue. Safe to run again: a work already here is
 * left alone, except that it gains a picture if it had none.
 *
 * Records come in order of trust. A work the Wikidata list shares with a museum
 * already loaded is that museum's work: it keeps the museum's record, and only
 * gains the new identifier and, if it needs one, the picture.
 *
 * @param {any} db
 * @param {any[]} records
 * @param {Map<string, {imageUrl: string, imageCredit: string, imageLicence: string}>} [images]
 *   pictures kept apart from the records they belong to, by "source:sourceId"
 */
export async function seedCatalogue(db, records, images = new Map()) {
  const venues = await db.prepare("SELECT id, slug, wikidata_qid FROM venues").all();
  const venueIds = new Map(venues.map((venue) => [venue.slug, venue.id]));
  const venueIdsByQid = new Map(venues.filter((v) => v.wikidata_qid).map((v) => [v.wikidata_qid, v.id]));

  const findBySource = db.prepare(
    "SELECT work_id FROM work_identifiers WHERE scheme = ? AND value = ?",
  );
  const findByAccession = db.prepare(
    `SELECT i.work_id FROM work_identifiers i JOIN works w ON w.id = i.work_id
      WHERE i.scheme LIKE '%\\_accession' AND i.value = ? AND w.home_venue_id = ?`,
  );
  const insertWork = db.prepare(`
    INSERT INTO works (
      slug, title, artist_display, artist_sort, date_display, date_begin, date_end,
      medium, dimensions, classification, culture, credit_line, home_venue_id,
      wikidata_qid, artist_qid, artist_ulan, catalogue_status, is_public_domain,
      source_name, source_url, image_url, image_credit, image_licence, fame
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id
  `);
  const insertIdentifier = db.prepare(
    "INSERT INTO work_identifiers (work_id, scheme, value) VALUES (?,?,?) ON CONFLICT DO NOTHING",
  );
  const insertDisplay = db.prepare(`
    INSERT INTO displays (work_id, venue_id, location_label, started_on, source,
                          confidence, last_seen_on)
    VALUES (?, ?, ?, NULL, 'institutional', 1.0, (now() AT TIME ZONE 'utc')::date)
  `);
  const addPicture = db.prepare(
    "UPDATE works SET image_url = ?, image_credit = ?, image_licence = ? WHERE id = ? AND image_url IS NULL",
  );
  const setFame = db.prepare("UPDATE works SET fame = ? WHERE id = ? AND fame <> ?");
  const slugTaken = db.prepare("SELECT 1 FROM works WHERE slug = ?");

  const venueOf = (record) => venueIds.get(record.venueSlug) ?? venueIdsByQid.get(record.venueQid) ?? null;
  const idScheme = (source) => `${source}_object_id`;

  /** The one work this record is about, if a museum's own record came first. */
  async function sameWork(record) {
    if (record.source !== "wikidata") return null;
    const byQid = await findBySource.all("wikidata", record.wikidataQid);
    // Two works under one Q-number is a contest a person settles, not a match.
    if (byQid.length) return byQid.length === 1 ? byQid[0].work_id : undefined;
    for (const number of record.inventory ?? []) {
      const byNumber = await findByAccession.all(number, venueOf(record));
      if (byNumber.length === 1) return byNumber[0].work_id;
    }
    return null;
  }

  const count = { inserted: 0, skipped: 0, joined: 0, displays: 0, pictured: 0 };

  await db.transaction(async () => {
    for (const record of records) {
      const source = record.source ?? "met";
      const picture = images.get(`${source}:${record.sourceId}`) ?? (record.imageUrl ? record : null);
      const refresh = async (workId) => {
        if (picture) {
          count.pictured += (
            await addPicture.run(picture.imageUrl, picture.imageCredit ?? null, picture.imageLicence ?? null, workId)
          ).changes;
        }
        if (record.fame) await setFame.run(record.fame, workId, record.fame);
      };

      const here = await findBySource.get(idScheme(source), String(record.sourceId));
      if (here) {
        await refresh(here.work_id);
        count.skipped++;
        continue;
      }
      const shared = await sameWork(record);
      if (shared === undefined) {
        count.skipped++;
        continue;
      }
      if (shared !== null) {
        await insertIdentifier.run(shared, idScheme(source), String(record.sourceId));
        await refresh(shared);
        count.joined++;
        continue;
      }

      let slug = slugify(`${record.title} ${artistTail(record.artistDisplay)}`);
      if (await slugTaken.get(slug)) slug = `${slug}-${record.sourceId.toLowerCase()}`;

      // Reconciliation status: the Met supplies the Q-number itself for most
      // objects, which is an institutional assertion, not a guess. Sources
      // that don't (the AIC) arrive unreconciled and go through
      // scripts/ingest/reconcile.mjs.
      const status = record.wikidataQid ? "matched" : "unreconciled";
      const venueId = venueOf(record);

      const { id: workId } = await insertWork.get(
        slug,
        record.title,
        record.artistDisplay || "",
        record.artistSort || "",
        record.dateDisplay || "",
        record.dateBegin,
        record.dateEnd,
        record.medium || "",
        record.dimensions || "",
        record.classification || "",
        record.culture || "",
        record.creditLine || "",
        venueId,
        record.wikidataQid,
        record.artistQid,
        record.artistUlan ?? null,
        status,
        record.isPublicDomain ? 1 : 0,
        SOURCE_NAMES[source] ?? source,
        record.url || null,
        picture?.imageUrl ?? null,
        picture?.imageCredit ?? null,
        picture?.imageLicence ?? null,
        record.fame ?? 0,
      );
      if (picture) count.pictured++;
      await insertIdentifier.run(workId, idScheme(source), String(record.sourceId));
      if (record.accession) {
        await insertIdentifier.run(workId, `${source}_accession`, record.accession);
      }
      if (record.wikidataQid) await insertIdentifier.run(workId, "wikidata", record.wikidataQid);
      if (record.artistUlan) await insertIdentifier.run(workId, "ulan", record.artistUlan);

      if (venueId && record.gallery) {
        // The Met numbers galleries; the AIC titles them.
        const label = /^\d/.test(record.gallery) ? `Gallery ${record.gallery}` : record.gallery;
        await insertDisplay.run(workId, venueId, label);
        count.displays++;
      }
      count.inserted++;
    }
  });

  return count;
}

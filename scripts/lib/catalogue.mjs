/**
 * Loading the catalogue: venues, works, where they hang, and their pictures.
 * Used by scripts/db.mjs and by the tests; takes a database handle.
 */

import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { insertMany, takeIds, updateMany } from "../../src/lib/db/bulk.mjs";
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
  const slugsByQid = new Map();
  const know = (qid, slug) => slugsByQid.set(qid, (slugsByQid.get(qid) ?? new Set()).add(slug));
  for (const v of await db.prepare("SELECT slug, wikidata_qid FROM venues WHERE wikidata_qid IS NOT NULL").all()) {
    know(v.wikidata_qid, v.slug);
  }
  const rows = new Map();
  for (const v of venues) {
    const qid = v.wikidata_qid ?? null;
    if (qid && [...(slugsByQid.get(qid) ?? [])].some((slug) => slug !== v.slug)) continue;
    if (qid) know(qid, v.slug);
    rows.set(v.slug, {
      slug: v.slug, name: v.name, kind: v.kind, city: v.city, country: v.country,
      lat: v.lat ?? null, lon: v.lon ?? null, url: v.url ?? null, wikidata_qid: qid,
    });
  }
  await insertMany(db, "venues", [...rows.values()], `
    ON CONFLICT(slug) DO UPDATE SET
      name = excluded.name, kind = excluded.kind, city = excluded.city,
      country = excluded.country, lat = excluded.lat, lon = excluded.lon,
      url = excluded.url, wikidata_qid = excluded.wikidata_qid`);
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
 * left alone, except that it gains a picture if it had none, and a title of
 * Wikidata's that has since been corrected.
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
  const venueOf = (record) => venueIds.get(record.venueSlug) ?? venueIdsByQid.get(record.venueQid) ?? null;
  const idScheme = (source) => `${source}_object_id`;

  // Every decision is made against these copies, which grow as records are
  // taken in, and only then written: asking the database about each record is
  // several round trips a record.
  const works = new Map();
  const slugs = new Set();
  for (const work of await db.prepare("SELECT id, slug, title, source_name, home_venue_id, image_url, fame FROM works").all()) {
    works.set(work.id, { row: work, isNew: false });
    slugs.add(work.slug);
  }
  const worksByIdentifier = new Map();
  const worksByAccession = new Map();
  const newIdentifiers = [];
  const file = (index, key, workId) => {
    const ids = index.get(key) ?? [];
    if (ids.includes(workId)) return;
    ids.push(workId);
    index.set(key, ids);
  };
  const know = (workId, scheme, value) => {
    file(worksByIdentifier, `${scheme} ${value}`, workId);
    if (scheme.endsWith("_accession")) {
      file(worksByAccession, `${works.get(workId).row.home_venue_id} ${value}`, workId);
    }
  };
  const identify = (workId, scheme, value) => {
    know(workId, scheme, value);
    newIdentifiers.push({ work_id: workId, scheme, value });
  };
  for (const row of await db.prepare("SELECT work_id, scheme, value FROM work_identifiers").all()) {
    know(row.work_id, row.scheme, row.value);
  }

  const freshSlug = (record) => {
    let slug = slugify(`${record.title} ${artistTail(record.artistDisplay)}`);
    if (slugs.has(slug)) slug = `${slug}-${record.sourceId.toLowerCase()}`;
    slugs.add(slug);
    return slug;
  };

  /** The one work this record is about, if a museum's own record came first. */
  function sameWork(record) {
    if (record.source !== "wikidata") return null;
    const byQid = worksByIdentifier.get(`wikidata ${record.wikidataQid}`) ?? [];
    // Two works under one Q-number is a contest a person settles, not a match.
    if (byQid.length) return byQid.length === 1 ? byQid[0] : undefined;
    const venueId = venueOf(record);
    if (venueId === null) return null;
    for (const number of record.inventory ?? []) {
      const byNumber = worksByAccession.get(`${venueId} ${number}`) ?? [];
      if (byNumber.length === 1) return byNumber[0];
    }
    return null;
  }

  const count = { inserted: 0, skipped: 0, joined: 0, displays: 0, pictured: 0 };
  const newDisplays = [];
  const newPictures = [];
  const newFame = [];
  const newTitles = [];
  const ids = (await takeIds(db, "works", records.length)).values();

  for (const record of records) {
    const source = record.source ?? "met";
    const picture = images.get(`${source}:${record.sourceId}`) ?? (record.imageUrl ? record : null);
    const refresh = (workId) => {
      const { row, isNew } = works.get(workId);
      if (picture && row.image_url === null) {
        row.image_url = picture.imageUrl;
        row.image_credit = picture.imageCredit ?? null;
        row.image_licence = picture.imageLicence ?? null;
        if (!isNew) newPictures.push(row);
        count.pictured++;
      }
      if (record.fame && record.fame !== row.fame) {
        row.fame = record.fame;
        if (!isNew) newFame.push(row);
      }
      // shortcut: the old address stops working; keep a redirect once people have had time to share it.
      if (!isNew && row.source_name === SOURCE_NAMES.wikidata && source === "wikidata" && row.title !== record.title) {
        row.title = record.title;
        slugs.delete(row.slug);
        row.slug = freshSlug(record);
        newTitles.push(row);
      }
    };

    const here = worksByIdentifier.get(`${idScheme(source)} ${record.sourceId}`)?.[0];
    if (here !== undefined) {
      refresh(here);
      count.skipped++;
      continue;
    }
    const shared = sameWork(record);
    if (shared === undefined) {
      count.skipped++;
      continue;
    }
    if (shared !== null) {
      identify(shared, idScheme(source), String(record.sourceId));
      refresh(shared);
      count.joined++;
      continue;
    }

    const slug = freshSlug(record);
    const workId = ids.next().value;
    const venueId = venueOf(record);
    works.set(workId, {
      isNew: true,
      row: {
        id: workId,
        slug,
        title: record.title,
        artist_display: record.artistDisplay || "",
        artist_sort: record.artistSort || "",
        date_display: record.dateDisplay || "",
        date_begin: record.dateBegin ?? null,
        date_end: record.dateEnd ?? null,
        medium: record.medium || "",
        dimensions: record.dimensions || "",
        classification: record.classification || "",
        culture: record.culture || "",
        credit_line: record.creditLine || "",
        home_venue_id: venueId,
        wikidata_qid: record.wikidataQid ?? null,
        artist_qid: record.artistQid ?? null,
        artist_ulan: record.artistUlan ?? null,
        // Reconciliation status: the Met supplies the Q-number itself for most
        // objects, which is an institutional assertion, not a guess. Sources
        // that don't (the AIC) arrive unreconciled and go through
        // scripts/ingest/reconcile.mjs.
        catalogue_status: record.wikidataQid ? "matched" : "unreconciled",
        is_public_domain: record.isPublicDomain ? 1 : 0,
        source_name: SOURCE_NAMES[source] ?? source,
        source_url: record.url || null,
        image_url: picture?.imageUrl ?? null,
        image_credit: picture?.imageCredit ?? null,
        image_licence: picture?.imageLicence ?? null,
        fame: record.fame ?? 0,
      },
    });
    if (picture) count.pictured++;
    identify(workId, idScheme(source), String(record.sourceId));
    if (record.accession) identify(workId, `${source}_accession`, record.accession);
    if (record.wikidataQid) identify(workId, "wikidata", record.wikidataQid);
    if (record.artistUlan) identify(workId, "ulan", record.artistUlan);

    if (venueId && record.gallery) {
      newDisplays.push({
        work_id: workId,
        venue_id: venueId,
        // The Met numbers galleries; the AIC titles them.
        location_label: /^\d/.test(record.gallery) ? `Gallery ${record.gallery}` : record.gallery,
        source: "institutional",
        confidence: 1,
        last_seen_on: new Date().toISOString().slice(0, 10),
      });
      count.displays++;
    }
    count.inserted++;
  }

  await db.transaction(async (tx) => {
    await insertMany(tx, "works", [...works.values()].filter((work) => work.isNew).map((work) => work.row));
    await insertMany(tx, "work_identifiers", newIdentifiers, "ON CONFLICT DO NOTHING");
    await insertMany(tx, "displays", newDisplays);
    await updateMany(tx, "works", newPictures.map(({ id, image_url, image_credit, image_licence }) => ({
      id, image_url, image_credit, image_licence,
    })), "image_url = new.image_url, image_credit = new.image_credit, image_licence = new.image_licence");
    await updateMany(tx, "works", newFame.map(({ id, fame }) => ({ id, fame })), "fame = new.fame");
    await updateMany(tx, "works", newTitles.map(({ id, title, slug }) => ({ id, title, slug })), "title = new.title, slug = new.slug");
  });

  return count;
}

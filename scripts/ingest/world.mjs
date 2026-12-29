#!/usr/bin/env node
/**
 * The world's best-known works, wherever they are.
 *
 *   node scripts/ingest/world.mjs [--min-editions 5] [--limit 12000]
 *
 * One museum's catalogue is no use to someone standing in the Louvre. Wikidata
 * (CC0) knows which works have an article in many Wikipedia languages, who made
 * them and where they are kept, so that list is the catalogue's second half.
 *
 * Pictures come from Wikimedia Commons, and only when both are true: the file
 * itself is marked public domain or CC0, and the work is out of copyright.
 * Either alone is not enough. A free photograph of a sculpture still in
 * copyright is still a picture of a work in copyright. Everything else stays
 * text only.
 *
 * Wikidata says where a work is kept, not whether it is on the wall today, so
 * these works get a home venue and no display.
 *
 * Answers are kept in data/cache/world, so stopping and starting again carries
 * on; delete it for new ones.
 *
 * Writes data/seed/world-catalogue.ndjson.gz and data/seed/world-venues.json.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { slugify } from "../../src/lib/text.mjs";
import { politeJson, remembered } from "../lib/polite-fetch.mjs";

const SPARQL = "https://query.wikidata.org/sparql";
const COMMONS = "https://commons.wikimedia.org/w/api.php";
const OUT = "data/seed/world-catalogue.ndjson.gz";
const CACHE = "data/cache/world";
const VENUES_OUT = "data/seed/world-venues.json";

/** What a person can stand in front of and log. Asked for one at a time: together they time out. */
const KINDS = {
  Q3305213: "Painting", Q860861: "Sculpture", Q179700: "Statue", Q22669139: "Fresco",
  Q219423: "Mural", Q79218: "Triptych", Q475476: "Diptych", Q1278452: "Polyptych",
  Q15711026: "Altarpiece", Q93184: "Drawing", Q11060274: "Print", Q125191: "Photograph",
  Q184296: "Tapestry", Q133067: "Mosaic", Q20437094: "Installation", Q245117: "Relief",
};

const kindQuery = (kind, editions) => `
SELECT ?item ?sitelinks WHERE {
  ?item wdt:P31 wd:${kind} ; wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks >= ${editions})
}`;

const detailQuery = (qids) => `
SELECT ?item ?itemLabel ?sitelinks ?creator ?creatorLabel ?died ?inception ?precision ?image
       ?inventory ?materialLabel ?place ?placeLabel ?museum ?coord ?cityLabel ?countryLabel WHERE {
  VALUES ?item { ${qids.map((qid) => `wd:${qid}`).join(" ")} }
  ?item wikibase:sitelinks ?sitelinks .
  OPTIONAL { ?item wdt:P170 ?creator . OPTIONAL { ?creator wdt:P570 ?died . } }
  OPTIONAL { ?item p:P571/psv:P571 [ wikibase:timeValue ?inception ; wikibase:timePrecision ?precision ] . }
  OPTIONAL { ?item wdt:P18 ?image . }
  OPTIONAL { ?item wdt:P217 ?inventory . }
  OPTIONAL { ?item wdt:P186 ?material . }
  OPTIONAL {
    ?item p:P276|p:P195 ?kept .
    ?kept ps:P276|ps:P195 ?place .
    FILTER NOT EXISTS { ?kept pq:P582 ?left . }
    OPTIONAL { ?place wdt:P625 ?coord . }
    OPTIONAL { ?place wdt:P131 ?city . }
    OPTIONAL { ?place wdt:P17 ?country . }
    BIND(EXISTS { ?place wdt:P31/wdt:P279* wd:Q33506 . } AS ?museum)
  }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" . }
}`;

const qidOf = (cell) => /\/entity\/(Q\d+)$/.exec(cell?.value ?? "")?.[1] ?? null;
const yearOf = (cell) => {
  const match = /^(-?\d+)-/.exec(cell?.value ?? "");
  return match ? Number(match[1]) : null;
};
const isLabel = (text) => Boolean(text) && !/^(Q\d+$|Category:)/.test(text);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const nth = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

/** Anybody can edit Wikidata. These titles had been defaced when the list was fetched. */
const TITLES = {
  Q311243: "Wanderer above the Sea of Fog",
  Q26706754: "Louis-Auguste Schwiter",
};
const titleOf = (qid, label) => TITLES[qid] ?? capital(label.replace(/\s+/g, " ").trim());

/** Wikidata files a museum under its borough or quarter; a visitor knows the city. */
const CITIES = {
  "Manhattan": "New York", "Brooklyn": "New York", "Queens": "New York",
  "City of Westminster": "London", "Royal Borough of Kensington and Chelsea": "London",
  "Saint-Germain-l'Auxerrois": "Paris", "Quartier Saint-Merri": "Paris",
  "Bezirk Mitte": "Berlin", "Hamburg-Mitte": "Hamburg", "Altstadt-Nord": "Cologne",
  "Maxvorstadt": "Munich", "Altstadt-Lehel": "Munich", "Landstraße": "Vienna",
  "borough 1": "Florence", "Roma Capitale": "Rome", "Venezia-Murano-Burano": "Venice",
  "Khamovniki District": "Moscow", "Śródmieście": "Warsaw",
  "Montjuïc": "Barcelona", "Sants-Montjuïc": "Barcelona",
  "Brussels-Capital Region": "Brussels", "Dublin City": "Dublin", "Glasgow City": "Glasgow",
};

export function cityName(city, country) {
  if (city === country && city !== "Vatican City") return "";
  return (
    CITIES[city] ??
    city
      .replace(/^\d+\w+ arrondissement of /, "")
      .replace(/^London Borough of .+/, "London")
      .replace(/^City of /, "")
      .replace(/ Municipality$/, "")
      .replace(/^(Budapest) district .+/, "$1")
  );
}

/** Wikidata dates carry how exactly they are known: 9 a year, 8 a decade, 7 a century. */
function period(year, precision) {
  if (year == null) return { dateDisplay: "", dateBegin: null, dateEnd: null };
  if (precision === 8) {
    const start = Math.floor(year / 10) * 10;
    return { dateDisplay: year < 0 ? `about ${-year} BC` : `${start}s`, dateBegin: start, dateEnd: start + 9 };
  }
  if (precision <= 7) {
    const century = Math.ceil(Math.abs(year) / 100);
    return year < 0
      ? { dateDisplay: `${nth(century)} century BC`, dateBegin: -century * 100, dateEnd: -(century - 1) * 100 - 1 }
      : { dateDisplay: `${nth(century)} century`, dateBegin: (century - 1) * 100 + 1, dateEnd: century * 100 };
  }
  return { dateDisplay: year < 0 ? `${-year} BC` : String(year), dateBegin: year, dateEnd: year };
}

/** @param {{makers: {died: number|null}[], dateEnd: number|null}} work */
export function outOfCopyright({ makers, dateEnd }, thisYear = new Date().getUTCFullYear()) {
  if (!makers.length) return dateEnd != null && dateEnd < 1850;
  return makers.every(
    ({ died }) => died != null && died < thisYear - 70 && (dateEnd == null || dateEnd <= died + 10),
  );
}

/** What one Commons answer lets us show, or null. */
export function commonsImage(info) {
  const licence = info?.extmetadata?.LicenseShortName?.value?.trim() ?? "";
  if (!/^(public domain|cc0( 1\.0)?|pdm-owner)$/i.test(licence)) return null;
  if (/copyright/i.test(info.extmetadata.Restrictions?.value ?? "")) return null;
  // Resized pictures come from thumb.wikimedia.org since 2026, small originals from upload.
  const url = URL.parse(info.thumburl ?? "");
  if (!["https://upload.wikimedia.org", "https://thumb.wikimedia.org"].includes(url?.origin)) return null;
  return { imageUrl: url.origin + url.pathname, imageCredit: "Wikimedia Commons", imageLicence: licence };
}

/**
 * What Commons says of each file. It answers a batch in parts when it has had
 * enough, naming where to go on in `continue`; a page not reached yet has no
 * `imageinfo`, which looks the same as a file that is gone.
 *
 * @param {string[]} files names without "File:"
 * @param {(url: string, init: RequestInit) => Promise<any>} json
 */
export async function commonsPictures(files, json) {
  const pictures = new Map();
  const refused = new Map();
  for (const batch of chunks([...new Set(files)], 50)) {
    const answers = new Map(batch.map((file) => [file, null]));
    let next = {};
    do {
      const answer = await json(COMMONS, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          action: "query", format: "json", formatversion: "2", prop: "imageinfo",
          iiprop: "url|extmetadata", iiextmetadatafilter: "LicenseShortName|Restrictions", iiurlwidth: "960",
          titles: batch.map((file) => `File:${file}`).join("|"),
          ...next,
        }).toString(),
      });
      const asked = new Map((answer.query?.normalized ?? []).map(({ from, to }) => [to, from]));
      for (const page of answer.query?.pages ?? []) {
        if (page.imageinfo) answers.set((asked.get(page.title) ?? page.title).replace(/^File:/, ""), page.imageinfo[0]);
      }
      next = answer.continue;
    } while (next);

    for (const [file, info] of answers) {
      const picture = commonsImage(info);
      if (picture) pictures.set(file, picture);
      else {
        const why = info ? (info.extmetadata?.LicenseShortName?.value ?? "no licence") : "no answer";
        refused.set(why, (refused.get(why) ?? 0) + 1);
      }
    }
  }
  return { pictures, refused };
}

/**
 * Wikidata answers one row per combination of values; this folds them back into
 * one record per work and one per venue.
 */
export function toWorldRecords(rows) {
  const items = new Map();
  for (const row of rows) {
    const qid = qidOf(row.item);
    if (!qid || !isLabel(row.itemLabel?.value)) continue;
    if (!items.has(qid)) items.set(qid, []);
    items.get(qid).push(row);
  }

  const works = [];
  const venues = new Map();
  for (const [qid, group] of items) {
    const first = group[0];
    const makers = new Map();
    const materials = new Set();
    const inventory = new Set();
    const places = new Map();
    let dated = null;
    for (const row of group) {
      const maker = qidOf(row.creator);
      if (maker && isLabel(row.creatorLabel?.value)) {
        makers.set(maker, { name: row.creatorLabel.value, died: yearOf(row.died) });
      }
      if (isLabel(row.materialLabel?.value)) materials.add(row.materialLabel.value);
      if (row.inventory) inventory.add(row.inventory.value);
      if (row.inception && (!dated || Number(row.precision?.value) > Number(dated.precision?.value))) dated = row;
      const place = qidOf(row.place);
      if (place && isLabel(row.placeLabel?.value) && !places.has(place)) places.set(place, row);
    }

    // The museum itself, before a department, a room or a private collection.
    const rank = (row) => (row.museum?.value === "true" ? 2 : 0) + (row.coord ? 1 : 0);
    const place = [...places.values()].sort((a, b) => rank(b) - rank(a))[0];
    let venue = null;
    if (place && rank(place) > 0) {
      const point = /Point\((\S+) (\S+)\)/.exec(place.coord?.value ?? "");
      const venueQid = qidOf(place.place);
      venue = venues.get(venueQid) ?? {
        slug: slugify(place.placeLabel.value),
        name: place.placeLabel.value,
        kind: place.museum?.value === "true" ? "museum" : "other",
        city: cityName(place.cityLabel?.value ?? "", place.countryLabel?.value ?? ""),
        country: place.countryLabel?.value ?? "",
        lat: point ? Number(point[2]) : null,
        lon: point ? Number(point[1]) : null,
        url: null,
        wikidata_qid: venueQid,
      };
      venues.set(venueQid, venue);
    }

    const artists = [...makers.entries()];
    const when = period(yearOf(dated?.inception), Number(dated?.precision?.value ?? 9));
    const file = /Special:FilePath\/(.+)$/.exec(first.image?.value ?? "")?.[1];
    const free = outOfCopyright({ makers: artists.map(([, maker]) => maker), dateEnd: when.dateEnd });
    works.push({
      source: "wikidata",
      sourceId: qid,
      accession: "",
      inventory: [...inventory],
      title: titleOf(qid, first.itemLabel.value),
      artistDisplay: artists.map(([, maker]) => maker.name).join(", "),
      artistSort: "",
      artistUlan: null,
      artistQid: artists.length === 1 ? artists[0][0] : null,
      wikidataQid: qid,
      ...when,
      medium: capital([...materials].join(", ")),
      dimensions: "",
      classification: "",
      culture: "",
      creditLine: "",
      gallery: "",
      isPublicDomain: free,
      url: `https://www.wikidata.org/wiki/${qid}`,
      venueSlug: venue?.slug ?? null,
      venueQid: venue?.wikidata_qid ?? null,
      fame: Number(first.sitelinks?.value ?? 0),
      commonsFile: free && file ? decodeURIComponent(file) : null,
    });
  }

  // Nobody visits the Department of Paintings: its works are at the Louvre.
  const museums = [...venues.values()].filter((venue) => venue.kind === "museum");
  for (const [qid, venue] of venues) {
    const whole = museums.find(
      (museum) =>
        (venue.name.startsWith("Department of ") && venue.name.endsWith(` of the ${museum.name}`)) ||
        venue.name.startsWith(`${museum.name} Department of `),
    );
    if (!whole) continue;
    for (const work of works) if (work.venueQid === qid) Object.assign(work, { venueSlug: whole.slug, venueQid: whole.wikidata_qid });
    venues.delete(qid);
  }

  // Two museums can share a name; the second gets its Q-number.
  const taken = new Set();
  for (const venue of venues.values()) {
    if (taken.has(venue.slug)) {
      const slug = `${venue.slug}-${venue.wikidata_qid.toLowerCase()}`;
      for (const work of works) if (work.venueQid === venue.wikidata_qid) work.venueSlug = slug;
      venue.slug = slug;
    }
    taken.add(venue.slug);
  }
  return { works, venues: [...venues.values()] };
}

function* chunks(list, size) {
  for (let i = 0; i < list.length; i += size) yield list.slice(i, i + size);
}

async function main() {
  const option = (name, fallback) => {
    const at = process.argv.indexOf(name);
    return at > 0 ? Number(process.argv[at + 1]) : fallback;
  };
  const editions = option("--min-editions", 5);
  const limit = option("--limit", 12000);

  const json = remembered(politeJson(1), CACHE);
  const ask = async (query) => {
    const answer = await json(SPARQL, {
      method: "POST",
      headers: { "content-type": "application/sparql-query", accept: "application/sparql-results+json" },
      body: query,
    });
    return answer.results.bindings;
  };

  const found = new Map();
  for (const [kind, name] of Object.entries(KINDS)) {
    const rows = await ask(kindQuery(kind, editions));
    for (const row of rows) {
      const qid = qidOf(row.item);
      if (!found.has(qid)) found.set(qid, { fame: Number(row.sitelinks.value), kind: name });
    }
    console.log(`  ${name.toLowerCase()}: ${rows.length}`);
  }
  const chosen = [...found.entries()].sort((a, b) => b[1].fame - a[1].fame).slice(0, limit);
  console.log(`world: ${found.size} works in ${editions}+ languages, keeping ${chosen.length}`);

  const rows = [];
  for (const batch of chunks(chosen.map(([qid]) => qid), 80)) {
    rows.push(...(await ask(detailQuery(batch))));
    if (rows.length) process.stdout.write(".");
  }
  console.log();
  const { works, venues } = toWorldRecords(rows);

  const files = works.map((work) => work.commonsFile).filter(Boolean);
  console.log(`world: ${works.filter((work) => work.isPublicDomain).length} out of copyright, ${files.length} of them with a file on Commons`);
  const { pictures, refused } = await commonsPictures(files, json);
  const reasons = [...refused].sort((a, b) => b[1] - a[1]).slice(0, 12);
  console.log(`commons: ${pictures.size} pictures; not used: ${reasons.map(([why, n]) => `${why} ${n}`).join(", ") || "none"}`);

  const records = works
    .map(({ commonsFile, ...work }) => ({
      ...work,
      classification: found.get(work.sourceId)?.kind ?? "",
      ...(pictures.get(commonsFile) ?? {}),
    }))
    .sort((a, b) => b.fame - a.fame);

  mkdirSync("data/seed", { recursive: true });
  writeFileSync(OUT, gzipSync(records.map((record) => JSON.stringify(record)).join("\n") + "\n", { level: 9 }));
  writeFileSync(VENUES_OUT, `${JSON.stringify(venues.sort((a, b) => a.slug.localeCompare(b.slug)), null, 1)}\n`);
  console.log(
    `world: ${records.length} works (${records.filter((r) => r.imageUrl).length} with a picture) ` +
      `in ${venues.length} places → ${OUT}`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(`world: ${error.message}\nWhat was fetched is kept. Run the same command again to carry on.`);
    process.exit(1);
  });
}

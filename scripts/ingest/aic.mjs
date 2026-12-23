#!/usr/bin/env node
/**
 * Art Institute of Chicago → Verso catalogue.
 *
 *   node scripts/ingest/aic.mjs
 *
 * The AIC is the exception §10.3 names: it publishes `is_on_view` and the
 * gallery title, so its on-view data needs no crowdsourcing at all. It also
 * publishes IIIF images for public-domain works under CC0, which is the one
 * clean answer to §10.5 in the whole landscape — so unlike the Met records,
 * these rows can carry an image_url.
 *
 * This reads the data file the museum publishes, not its search API: a search
 * stops at 1,000 results, and its documentation asks anyone who wants more to
 * use the file (https://api.artic.edu/docs/#data-dumps). It is 125 MB, kept in
 * data/cache; delete it there for a newer one.
 *
 * Requires curl, bzip2 and network access to artic-api-data.s3.amazonaws.com.
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { USER_AGENT } from "../lib/polite-fetch.mjs";
import { tarFiles } from "../lib/tar.mjs";

const DUMP = "https://artic-api-data.s3.amazonaws.com/artic-api-data.tar.bz2";
const CACHE = "data/cache/artic-api-data.tar.bz2";
const OUT = "data/seed/aic-catalogue.ndjson.gz";
const IIIF = "https://www.artic.edu/iiif/2";

export function toRecord(item) {
  return {
    source: "aic",
    sourceId: String(item.id),
    accession: item.main_reference_number ?? "",
    title: (item.title ?? "").trim(),
    artistDisplay: (item.artist_title ?? "").trim(),
    artistSort: (item.artist_title ?? "").trim(),
    artistBio: "",
    artistUlan: null,
    artistQid: null,
    // The AIC does not publish Q-numbers; these rows go through
    // scripts/ingest/reconcile.mjs rather than arriving pre-reconciled.
    wikidataQid: null,
    dateDisplay: (item.date_display ?? "").trim(),
    dateBegin: item.date_start ?? null,
    dateEnd: item.date_end ?? null,
    medium: (item.medium_display ?? "").trim(),
    dimensions: (item.dimensions ?? "").trim(),
    classification: (item.classification_title ?? "").trim(),
    // With no named maker, artist_display holds a place or a people ("Nevers,
    // France"): not an artist, and closer than the country.
    culture: ((item.artist_title ? null : item.artist_display) ?? item.place_of_origin ?? "")
      .replace(/\s*\n\s*/g, ", ")
      .trim(),
    creditLine: (item.credit_line ?? "").trim(),
    department: "",
    gallery: (item.gallery_title ?? "").trim(),
    isHighlight: false,
    isPublicDomain: Boolean(item.is_public_domain),
    url: `https://www.artic.edu/artworks/${item.id}`,
    venueSlug: "art-institute-chicago",
    // Only public-domain works get an image. Everything else stays text-only
    // until there is a licence to point at (§10.5).
    imageUrl:
      item.is_public_domain && item.image_id
        ? `${IIIF}/${item.image_id}/full/843,/0/default.jpg`
        : null,
    imageCredit: item.is_public_domain && item.image_id ? "Art Institute of Chicago" : null,
    imageLicence: item.is_public_domain && item.image_id ? "CC0" : null,
    tags: [],
  };
}

/** The works on view in the museum's data file, given unzipped. */
export async function worksOnView(stream) {
  const records = [];
  for await (const { body } of tarFiles(stream, (name) => /\/json\/artworks\/\d+\.json$/.test(name))) {
    const parsed = JSON.parse(body.toString("utf8"));
    const item = parsed.data ?? parsed;
    if (item.is_on_view && item.title?.trim()) records.push(toRecord(item));
  }
  return records.sort((a, b) => Number(a.sourceId) - Number(b.sourceId));
}

/** Fetches the file once. A download that stops carries on where it was. */
function download() {
  if (existsSync(CACHE)) return;
  mkdirSync(path.dirname(CACHE), { recursive: true });
  const { status, error } = spawnSync(
    "curl",
    ["-fSL", "--retry", "5", "-C", "-", "-A", USER_AGENT, "-o", `${CACHE}.part`, DUMP],
    { stdio: "inherit" },
  );
  if (error || status !== 0) throw new Error(`could not download ${DUMP}: ${error?.message ?? `curl ended with ${status}`}`);
  renameSync(`${CACHE}.part`, CACHE);
}

async function main() {
  download();
  const unzip = spawn("bzip2", ["-dc", CACHE], { stdio: ["ignore", "pipe", "inherit"] });
  const failed = new Promise((_, reject) => unzip.on("error", (error) => reject(new Error(`bzip2 is needed: ${error.message}`))));
  let records;
  try {
    records = await Promise.race([worksOnView(unzip.stdout), failed]);
  } catch (error) {
    // Half a file, or two halves of different ones: only a new copy helps.
    if (/ends too early/.test(error.message)) rmSync(CACHE);
    throw error;
  } finally {
    unzip.kill();
  }
  if (!records.length) throw new Error("no work on view in the museum's data file: its layout has changed");
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, gzipSync(records.map((record) => JSON.stringify(record)).join("\n") + "\n", { level: 9 }));
  console.log(`chicago: ${records.length} works on view (${records.filter((r) => r.imageUrl).length} with a CC0 picture) → ${OUT}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(`chicago: ${error.message}`);
    process.exit(1);
  });
}

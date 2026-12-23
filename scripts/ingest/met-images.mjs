#!/usr/bin/env node
/**
 * Pictures for the Met's works.
 *
 *   node scripts/ingest/met-images.mjs [--limit N]
 *
 * MetObjects.csv has no pictures, but the Met's collection API does, and both
 * are under its Open Access policy: pictures of public-domain works are CC0.
 * One request per work, about 15 minutes for the launch catalogue. Answers are
 * kept in data/cache as they arrive, so stopping and starting again carries on.
 *
 * Writes data/seed/met-images.ndjson.gz, which `npm run db:seed` reads.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { readNdjsonGz } from "../lib/catalogue.mjs";
import { politeJson } from "../lib/polite-fetch.mjs";

const API = "https://collectionapi.metmuseum.org/public/collection/v1/objects";
const CATALOGUE = "data/seed/met-catalogue.ndjson.gz";
const CACHE = "data/cache/met-images.ndjson";
const OUT = "data/seed/met-images.ndjson.gz";

/** What one API answer lets us show, or null. */
export function metImage(object) {
  const url = object?.primaryImageSmall ?? "";
  if (!object?.isPublicDomain || !url.startsWith("https://images.metmuseum.org/")) return null;
  return { imageUrl: url, imageCredit: "The Metropolitan Museum of Art", imageLicence: "CC0" };
}

async function main() {
  const flag = process.argv.indexOf("--limit");
  const limit = flag > 0 ? Number(process.argv[flag + 1]) : Infinity;

  mkdirSync(path.dirname(CACHE), { recursive: true });
  const done = new Map();
  if (existsSync(CACHE)) {
    for (const line of readFileSync(CACHE, "utf8").split("\n")) {
      // A run stopped mid-write leaves half a line; that work is asked for again.
      try {
        const row = JSON.parse(line);
        done.set(row.sourceId, row);
      } catch {}
    }
  }

  const wanted = [];
  for await (const record of readNdjsonGz(CATALOGUE)) {
    if (record.isPublicDomain && !done.has(record.sourceId)) wanted.push(record.sourceId);
  }
  const queue = wanted.slice(0, limit);
  const total = queue.length;
  console.log(`met pictures: ${done.size} already known, ${total} to ask for`);

  const get = politeJson(10);
  let asked = 0;
  let missed = 0;
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      let object;
      try {
        object = await get(`${API}/${id}`);
      } catch (error) {
        // One bad record is left for the next run; a museum that stopped answering ends this one.
        console.error(`  ${id}: ${error.message}`);
        if (++missed >= 5) queue.length = 0;
        continue;
      }
      const row = { sourceId: id, ...(metImage(object) ?? { imageUrl: null }) };
      done.set(id, row);
      appendFileSync(CACHE, `${JSON.stringify(row)}\n`);
      if (++asked % 500 === 0) console.log(`  ${asked} of ${total}`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));

  const pictured = [...done.values()].filter((row) => row.imageUrl).sort((a, b) => Number(a.sourceId) - Number(b.sourceId));
  writeFileSync(OUT, gzipSync(pictured.map((row) => JSON.stringify(row)).join("\n") + "\n", { level: 9 }));
  console.log(`met pictures: ${pictured.length} → ${OUT}`);
  if (missed) throw new Error(`${total - asked} works still to ask for`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(`${error.message}\nWhat was fetched is kept. Run the same command again to carry on.`);
    process.exit(1);
  });
}

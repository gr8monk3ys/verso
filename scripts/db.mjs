#!/usr/bin/env node
/**
 * Database lifecycle: migrate | reset | seed | demo
 *
 *   node scripts/db.mjs migrate   apply schema (idempotent)
 *   node scripts/db.mjs reset     delete the database file and re-apply
 *   node scripts/db.mjs seed      load venues + the reconciled launch catalogue
 *   node scripts/db.mjs demo      add demo users, sightings, lists, follows
 */

import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { openDb, DB_PATH } from "./lib/db.mjs";
import { isRemoteUrl } from "../src/lib/db/driver.mjs";
import { readNdjsonGz, seedCatalogue, seedVenues } from "./lib/catalogue.mjs";
import { seedDemo } from "./lib/demo.mjs";
import { flagDuplicateQids } from "../src/lib/domain/reconciliation.mjs";
import { buildArtists } from "../src/lib/domain/artist-store.mjs";
import { loadExhibitions } from "./ingest/exhibitions.mjs";

const SEED_DIR = path.join("data", "seed");
const EXHIBITIONS = path.join(SEED_DIR, "exhibitions.json");

/** Files in data/seed by ending, in name order, so a second source just drops in. */
function seedFiles(ending) {
  if (!existsSync(SEED_DIR)) return [];
  return readdirSync(SEED_DIR)
    .filter((name) => name.endsWith(ending))
    .sort()
    .map((name) => path.join(SEED_DIR, name));
}

/**
 * Every *-catalogue.ndjson.gz (aic, met, then world, which defers to both) and
 * every <source>-images.ndjson.gz.
 */
async function readCatalogue() {
  const records = [];
  for (const file of seedFiles("-catalogue.ndjson.gz")) {
    for await (const record of readNdjsonGz(file)) records.push(record);
  }
  if (!records.length) {
    console.error(`no catalogue in ${SEED_DIR}\nRun: node scripts/ingest/met.mjs --limit 10000`);
    process.exit(1);
  }
  const images = new Map();
  for (const file of seedFiles("-images.ndjson.gz")) {
    const source = path.basename(file).split("-")[0];
    for await (const image of readNdjsonGz(file)) images.set(`${source}:${image.sourceId}`, image);
  }
  return { records, images };
}

const command = process.argv[2] ?? "migrate";

async function main() {
  if (command === "reset") {
    // reset means "delete the local store and start over" — a local-only
    // operation. Refuse against a remote URL rather than dropping a Neon
    // database from a one-word command; Neon has its own tooling for that.
    // (Don't echo DB_PATH here — a postgres:// URL carries the password.)
    if (isRemoteUrl(DB_PATH)) {
      console.error(
        "reset only works on a local database. DATABASE_URL points at a remote Postgres server; use the Neon console or CLI to reset it.",
      );
      process.exit(1);
    }
    // PGlite persists to a directory (data/pgdata), not a single file.
    if (existsSync(DB_PATH)) rmSync(DB_PATH, { recursive: true, force: true });
    await (await openDb()).close();
    console.log(`reset ${DB_PATH}`);
    return;
  }

  const db = await openDb();

  if (command === "migrate") {
    // A postgres:// URL carries the password.
    console.log(`schema applied to ${isRemoteUrl(DB_PATH) ? new URL(DB_PATH).host : DB_PATH}`);
  } else if (command === "seed") {
    // venues.json first: its names and slugs win over the world list's.
    let venues = 0;
    for (const file of ["venues.json", "world-venues.json"].map((name) => path.join(SEED_DIR, name))) {
      if (existsSync(file)) venues += await seedVenues(db, JSON.parse(readFileSync(file, "utf8")));
    }
    const { records, images } = await readCatalogue();
    const result = await seedCatalogue(db, records, images);
    const total = (await db.prepare("SELECT COUNT(*) AS n FROM works").get()).n;
    console.log(
      `venues ${venues} · works +${result.inserted} (skipped ${result.skipped}, joined ${result.joined}) · ` +
        `pictures +${result.pictured} · displays +${result.displays} · catalogue ${total}`,
    );
    // The museum's own Wikidata links are an assertion, not a proof. Where one
    // Q-number arrives on two objects, both rows go to the human queue rather
    // than one of them silently winning.
    // Artists are derived from works, so they are rebuilt whenever the catalogue
    // is. An artist is a person; artist_display is a string that sometimes names
    // two of them.
    const datesPath = path.join(SEED_DIR, "artist-dates.json");
    const dates = existsSync(datesPath)
      ? JSON.parse(readFileSync(datesPath, "utf8")).dates
      : {};
    const artists = await buildArtists(db, { dates });
    console.log(
      `artists ${artists.artists} across ${artists.works} works ` +
        `(${artists.joined} joined by name, ${artists.refused.length} contested names refused)`,
    );

    const duplicates = await flagDuplicateQids(db);
    if (duplicates.flagged) {
      console.log(
        `conflicted ${duplicates.flagged} works across ${duplicates.qids.length} ` +
          `duplicated Q-numbers (${duplicates.qids.join(", ")}) → /internal/reconciliation`,
      );
    }

    // Real exhibitions, from the museum's public listing (see the loader for
    // why this is a checked-in file rather than a scraper).
    if (existsSync(EXHIBITIONS)) {
      const shows = await loadExhibitions(db, JSON.parse(readFileSync(EXHIBITIONS, "utf8")));
      console.log(
        `exhibitions +${shows.inserted} (updated ${shows.updated}` +
          (shows.skipped.length ? `, skipped ${shows.skipped.length}` : "") +
          `)`,
      );
    }
    // A server gathers planner statistics in its own time; the first visitors should not wait for it.
    await db.exec("ANALYZE");
  } else if (command === "demo") {
    const summary = await seedDemo(db);
    // Mark the dataset as generated, so the metric gates can say so instead of
    // reporting a PASS that reads like evidence about real users.
    await db
      .prepare(
        "INSERT INTO meta (key, value) VALUES ('dataset', 'demo') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
      )
      .run();
    console.log(
      Object.entries(summary)
        .map(([key, value]) => `${key} ${value}`)
        .join(" · "),
    );
  } else {
    console.error(`unknown command: ${command}`);
    process.exit(1);
  }

  await db.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

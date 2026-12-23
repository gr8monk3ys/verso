#!/usr/bin/env node
/**
 * Every source after the Met's own list, side by side: each talks to a
 * different server, and one that fails does not stop the others. Each keeps
 * what it fetched, so running this again only does what is missing.
 *
 *   node scripts/ingest/build.mjs [aic] [world] [met-images]    all three unless named
 */
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";

/** Runs each script with node; resolves to the names of those that failed. */
export async function runAll(scripts) {
  const ends = await Promise.all(
    scripts.map(
      (script) =>
        new Promise((resolve) => {
          spawn(process.execPath, [script], { stdio: "inherit" }).on("close", (code) => resolve([script, code]));
        }),
    ),
  );
  return ends.filter(([, code]) => code !== 0).map(([script]) => script);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const named = process.argv.slice(2);
  const failed = await runAll((named.length ? named : ["aic", "world", "met-images"]).map((name) => `scripts/ingest/${name}.mjs`));
  if (failed.length) {
    console.error(`\nNot finished: ${failed.join(", ")}. The rest is written. Run this again to carry on.`);
    process.exit(1);
  }
  console.log("\nEverything asked for is written. Commit data/seed.");
}

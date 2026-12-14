import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { openDatabase, prepareDatabase } from "../src/lib/db/driver.mjs";

const SCHEMA = readFileSync(path.join("src", "lib", "db", "schema.sql"), "utf8");

test("a local database has planner statistics once it is prepared", async () => {
  const db = await openDatabase(":memory:");
  await prepareDatabase(db, ":memory:", SCHEMA);
  // -1 is Postgres for "never analysed", which plans every join as one row per table.
  const row = await db.prepare("SELECT reltuples FROM pg_class WHERE relname = 'sightings'").get();
  assert.notEqual(row.reltuples, -1);
});

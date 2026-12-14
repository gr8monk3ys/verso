import test from "node:test";
import assert from "node:assert/strict";
import { isRealTime } from "../src/lib/domain/dates.mjs";
import { createSighting, updateSighting } from "../src/lib/domain/sighting-store.mjs";
import { addUser, addWork, testDb } from "./helpers.mjs";

function seeded(seed) {
  const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const between = (low, high) => low + Math.floor(next() * (high - low + 1));
  return { next, between };
}
const two = (value) => String(value).padStart(2, "0");

test("a day or a time is real exactly when the database can read it", async () => {
  const db = await testDb();
  const casts = async (value, type) => {
    try {
      await db.prepare(`SELECT ?::${type} AS value`).get(value);
      return true;
    } catch {
      return false;
    }
  };
  const random = seeded(7);
  for (let round = 0; round < 400; round++) {
    // Mostly plausible, with months to 13, days to 32, hours to 24 and seconds to 60 mixed in.
    const day = `${random.between(1900, 2100)}-${two(random.between(0, 13))}-${two(random.between(0, 32))}`;
    const time = `${day} ${two(random.between(0, 24))}:${two(random.between(0, 60))}:${two(random.between(0, 60))}`;
    assert.equal(isRealTime(day), await casts(day, "date"), day);
    // Postgres reads 24:00:00 and a 60th second as the next day or minute; a diary has no use for either.
    if (!/ 24:|:60/.test(time)) assert.equal(isRealTime(time), await casts(time, "timestamp"), time);
    else assert.equal(isRealTime(time), false, time);
  }
  await db.close();
});

test("the days and times nobody means are refused", () => {
  for (const value of [
    "2026-02-30",
    "2025-02-29",
    "0000-01-01",
    "1899-12-31",
    "2026-13-01",
    "2026-1-1",
    "banana",
    "",
    "2026-07-29T10:00:00",
    "2026-07-29 25:00:00",
    "2026-07-29 10:00",
    " 2026-07-29",
    "2026-07-29; DROP TABLE sightings",
  ]) {
    assert.equal(isRealTime(value), false, JSON.stringify(value));
  }
  for (const value of ["2024-02-29", "1900-01-01", "2026-07-29", "2026-07-29 23:59:59"]) {
    assert.equal(isRealTime(value), true, value);
  }
});

test("an edit with an impossible date keeps the date the sighting had", async () => {
  const db = await testDb();
  const userId = await addUser(db, "ada");
  const workId = await addWork(db, "the-work");
  const { id } = await createSighting(db, { userId, workId, seenOn: "2026-07-29" });
  const seenOn = async (patch) => (await updateSighting(db, id, userId, patch)).seen_on;

  for (const impossible of ["2026-02-30", "banana", "2026-07-29 10:00:00", ""]) {
    assert.equal(await seenOn({ seenOn: impossible, review: "Still good." }), "2026-07-29", impossible);
  }
  assert.equal(await seenOn({ seenOn: "2024-02-29" }), "2024-02-29");
  assert.equal(await seenOn({ review: "No date posted." }), "2024-02-29");
  assert.equal(await seenOn({ seenOn: null }), null);
  // What every feed does with the column: it must still cast.
  await db.prepare("SELECT seen_on::date FROM sightings").all();
  await db.close();
});

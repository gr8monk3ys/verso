import { test } from "node:test";
import assert from "node:assert/strict";
import { testDb, addVenue, addWork } from "./helpers.mjs";
import { venuesWithWorks, worksAt } from "../src/lib/domain/venue-store.mjs";

const hang = (db, workId, venueId, label = null) =>
  db.prepare("INSERT INTO displays (work_id, venue_id, location_label, source, confidence) VALUES (?,?,?,'institutional',1.0)").run(workId, venueId, label);
const fame = (db, id, n) => db.prepare("UPDATE works SET fame = ? WHERE id = ?").run(n, id);

test("a museum counts as a place to log when works are kept there, even if nobody says what is on the wall", async () => {
  const db = await testDb();
  const louvre = await addVenue(db, "louvre");
  const met = await addVenue(db, "met");
  await addVenue(db, "empty");
  await addWork(db, "mona-lisa", { venueId: louvre });
  const wheat = await addWork(db, "wheat-field", { venueId: met });
  await addWork(db, "in-storage", { venueId: met });
  await hang(db, wheat, met);

  const venues = await venuesWithWorks(db);
  assert.deepEqual(
    venues.map((v) => [v.slug, v.works_here, v.work_count]),
    [["met", 2, 1], ["louvre", 1, 0]],
  );
});

test("a work on loan is at the museum showing it, not at the one that owns it", async () => {
  const db = await testDb();
  const home = await addVenue(db, "home");
  const away = await addVenue(db, "away");
  const work = await addWork(db, "lent", { venueId: home });
  await hang(db, work, away, "Room 2");

  assert.deepEqual((await worksAt(db, home)).map((w) => w.slug), []);
  assert.deepEqual((await worksAt(db, away)).map((w) => [w.slug, w.on_view, w.location_label]), [["lent", 1, "Room 2"]]);
  assert.deepEqual((await venuesWithWorks(db)).map((v) => v.slug), ["away"]);
});

test("what is on the wall comes first, then the best known", async () => {
  const db = await testDb();
  const met = await addVenue(db, "met");
  await addWork(db, "obscure", { venueId: met });
  await fame(db, await addWork(db, "famous", { venueId: met }), 90);
  await hang(db, await addWork(db, "hanging", { venueId: met }), met);

  assert.deepEqual((await worksAt(db, met)).map((w) => w.slug), ["hanging", "famous", "obscure"]);
  assert.deepEqual((await worksAt(db, met, { limit: 1, offset: 1 })).map((w) => w.slug), ["famous"]);
});

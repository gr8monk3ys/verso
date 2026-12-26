import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { localDay, openStore } from "../src/core/store.ts";
import { ME, MET, newStore, sqlite, work } from "./helpers.ts";

test("what was logged is there after the app is killed and opened again", async () => {
  const folder = mkdtempSync(join(tmpdir(), "verso-"));
  try {
    const path = join(folder, "verso.db");
    const first = sqlite(path);
    const store = await openStore(first);
    await store.log({ key: "a", userId: ME, work: work(1), venue: MET });
    await store.rate("a", 9);
    // No close: a phone that runs out of battery does not say goodbye.
    const again = await openStore(sqlite(path));
    const [entry] = await again.diary(ME);
    assert.deepEqual([entry!.title, entry!.rating, entry!.venue_name], ["Work 1", 9, MET.name]);
    assert.equal(await again.waitingCount(ME), 1);
    first.close();
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test("one member's diary is not shown to another on the same phone", async () => {
  const store = await newStore();
  await store.log({ key: "a", userId: ME, work: work(1), venue: MET });
  assert.deepEqual(await store.diary(8), []);
  assert.equal(await store.unsyncedCount(8), 0);
  assert.equal(await store.unsyncedCount(ME), 1);
});

test("a Sighting is dated by the day it is where the phone is", () => {
  assert.equal(localDay(new Date(2026, 11, 25, 23, 59)), "2026-12-25");
  assert.equal(localDay(new Date(2026, 0, 2, 0, 1)), "2026-01-02");
});

test("museums and a museum's works are kept, and refreshing one does not lose the other", async () => {
  const store = await newStore();
  const met = { id: 1, slug: "met", name: "The Met", city: "New York", country: "United States", works: 2 };
  await store.keepVenues([met, { ...met, id: 2, slug: "aic", name: "Art Institute", works: 5 }]);
  const works = [{ ...work(1, "The Harvesters"), gallery: null, haystack: "the harvesters" }];
  await store.keepWorks(1, works);
  await store.keepVenues([{ ...met, name: "The Met Fifth Avenue" }]);
  assert.deepEqual(await store.works(1), works);
  assert.deepEqual(await store.works(2), []);
  assert.deepEqual((await store.venues()).map((v) => [v.name, v.isKept]), [["Art Institute", 0], ["The Met Fifth Avenue", 1]]);
});

test("only a Sighting the server refused can be removed from the phone", async () => {
  const store = await newStore();
  await store.log({ key: "a", userId: ME, work: work(1), venue: MET });
  await store.addPhoto("a", "a.jpg");
  assert.equal(await store.removeRefused("a"), null);
  assert.equal((await store.diary(ME)).length, 1);
  await store.refuse("a", "There is no such work.");
  assert.equal(await store.removeRefused("a"), "a.jpg");
  assert.equal((await store.diary(ME)).length, 0);
});

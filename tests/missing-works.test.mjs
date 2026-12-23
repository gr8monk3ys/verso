import test from "node:test";
import assert from "node:assert/strict";
import { addMissingWork, missingWork, settleMissingWork, similarWorks } from "../src/lib/domain/missing-works.mjs";
import { canSeeSighting, changeSightingWork, createSighting, PUBLIC_SIGHTINGS, workFor } from "../src/lib/domain/sighting-store.mjs";
import { EXPORT_FORMAT, importSightings } from "../src/lib/domain/export-store.mjs";
import { mergeWork } from "../src/lib/domain/reconciliation.mjs";
import { venuesWithWorks, worksAt } from "../src/lib/domain/venue-store.mjs";
import { buildArtists } from "../src/lib/domain/artist-store.mjs";
import { addUser, addVenue, addWork, testDb } from "./helpers.mjs";

const count = async (db, from, ...params) =>
  (await db.prepare(`SELECT COUNT(*) AS n FROM ${from}`).get(...params)).n;

/** Ada logs a bronze the catalogue does not have. */
async function adaAddsABronze() {
  const db = await testDb();
  const ada = await addUser(db, "ada");
  const ben = await addUser(db, "ben");
  const museum = await addVenue(db, "town-museum");
  const work = await addMissingWork(db, {
    userId: ada,
    title: "  Unlisted   Bronze ",
    artist: "Nobody Known",
    date: "1931",
    venueId: museum,
    location: "Room 2",
    note: "acc. 12",
  });
  const sighting = await createSighting(db, { userId: ada, workId: work.id, venueId: museum, seenOn: "2026-12-20", rating: 8 });
  return { db, ada, ben, museum, work, sighting };
}

test("a member can log a missing work at once, and staff are asked to check it", async () => {
  const { db, ada, museum, work, sighting } = await adaAddsABronze();
  assert.equal(sighting.work_id, work.id);
  assert.equal(work.slug, "unlisted-bronze-known");
  const row = await db.prepare("SELECT * FROM works WHERE id = ?").get(work.id);
  assert.deepEqual(
    [row.title, row.artist_display, row.date_display, row.home_venue_id, row.source_name, row.image_url],
    ["Unlisted Bronze", "Nobody Known", "1931", museum, "member", null],
  );
  assert.deepEqual(await missingWork(db, work.id), { user_id: ada, status: "open" });
});

test("two missing works with one name get two addresses, and a title with no letters gets one", async () => {
  const db = await testDb();
  const ada = await addUser(db, "ada");
  await addWork(db, "untitled");
  const slugs = [];
  for (const title of ["Untitled", "Untitled", "無題"]) slugs.push((await addMissingWork(db, { userId: ada, title })).slug);
  assert.equal(new Set([...slugs, "untitled"]).size, 4);
  assert.ok(slugs.every((slug) => /^[a-z0-9-]+$/.test(slug)), String(slugs));
});

test("nothing is added without a title, and a control character is not an error", async () => {
  const db = await testDb();
  const ada = await addUser(db, "ada");
  assert.equal(await addMissingWork(db, { userId: ada, title: " \u0000 " }), undefined);
  assert.equal(await count(db, "works"), 0);
  assert.ok(await addMissingWork(db, { userId: ada, title: "Two\u0000Fish", venueId: 999 }));
});

test("until staff have checked it, only the member who added it can find it", async () => {
  const { db, ada, ben, museum, sighting } = await adaAddsABronze();
  await buildArtists(db);
  assert.equal(await count(db, `${PUBLIC_SIGHTINGS} s`), 0);
  assert.equal(await canSeeSighting(db, ada, sighting.id), true);
  assert.equal(await canSeeSighting(db, ben, sighting.id), false);
  assert.deepEqual(await worksAt(db, museum), []);
  assert.deepEqual(await venuesWithWorks(db), []);
  assert.equal(await count(db, "artists"), 0);
  assert.deepEqual(await similarWorks(db, { title: "Unlisted Bronze" }), []);
});

test("accepting it, with the label's own spelling, shows it to everyone and tells the member", async () => {
  const { db, ada, ben, museum, work, sighting } = await adaAddsABronze();
  const degas = await addWork(db, "dancer", { artist: "Edgar Degas" });
  await buildArtists(db);
  const request = await db.prepare("SELECT id FROM work_requests").get();
  assert.deepEqual(
    await settleMissingWork(db, request.id, { decision: "add", title: "Little Bronze", artist: "Edgar Degas" }),
    { slug: work.slug },
  );
  assert.equal(await canSeeSighting(db, ben, sighting.id), true);
  assert.deepEqual((await worksAt(db, museum)).map((row) => row.title), ["Little Bronze"]);
  assert.equal(await count(db, "work_artists a JOIN work_artists b ON b.artist_id = a.artist_id WHERE a.work_id = ? AND b.work_id = ?", work.id, degas), 1);
  assert.equal((await db.prepare("SELECT work_count FROM artists").get()).work_count, 2);
  const alert = await db.prepare("SELECT user_id, body, href FROM notifications").get();
  assert.deepEqual(alert, { user_id: ada, body: "Little Bronze is in the catalogue now. Thank you for adding it.", href: `/work/${work.slug}` });
});

test("a refused work stays in the diary of the member who added it and nowhere else", async () => {
  const { db, ada, ben, museum, work, sighting } = await adaAddsABronze();
  const request = await db.prepare("SELECT id FROM work_requests").get();
  await settleMissingWork(db, request.id, { decision: "refuse" });
  assert.equal((await missingWork(db, work.id)).status, "rejected");
  assert.equal(await canSeeSighting(db, ada, sighting.id), true);
  assert.equal(await canSeeSighting(db, ben, sighting.id), false);
  assert.deepEqual(await worksAt(db, museum), []);
});

test("staff can say which work it is, and the sighting moves there", async () => {
  const { db, ben, work, sighting } = await adaAddsABronze();
  const real = await addWork(db, "the-real-bronze", { title: "The Real Bronze" });
  const request = await db.prepare("SELECT id FROM work_requests").get();

  assert.deepEqual(await settleMissingWork(db, request.id, { decision: "same", sameAs: "no-such-work" }), {
    error: "There is no work at that address.",
  });
  assert.equal((await missingWork(db, work.id)).status, "open");

  for (const wrong of [work.slug]) {
    assert.ok((await settleMissingWork(db, request.id, { decision: "same", sameAs: wrong })).error);
  }
  assert.deepEqual(
    await settleMissingWork(db, request.id, { decision: "same", sameAs: "https://verso.example/work/the-real-bronze?x=1" }),
    { slug: "the-real-bronze" },
  );
  assert.equal((await db.prepare("SELECT work_id FROM sightings WHERE id = ?").get(sighting.id)).work_id, real);
  assert.equal(await canSeeSighting(db, ben, sighting.id), true);
  assert.equal(await count(db, "works"), 1);
});

test("merging an unchecked work anywhere never hides the work that stays", async () => {
  const { db, work } = await adaAddsABronze();
  const real = await addWork(db, "the-real-bronze");
  await mergeWork(db, work.id, real);
  assert.equal(await missingWork(db, real), undefined);
});

test("a decision is made once", async () => {
  const { db, work } = await adaAddsABronze();
  const request = await db.prepare("SELECT id FROM work_requests").get();
  await settleMissingWork(db, request.id, { decision: "add" });
  assert.ok((await settleMissingWork(db, request.id, { decision: "refuse" })).error);
  assert.equal(await missingWork(db, work.id), undefined);
});

test("a work that may already be there is offered before a second one is made", async () => {
  const db = await testDb();
  await addWork(db, "sunflowers-gogh", { title: "Sunflowers", artist: "Vincent van Gogh" });
  await addWork(db, "sunflowers-other", { title: "Sunflowers in a Field", artist: "Someone Else" });
  const slugs = async (query) => (await similarWorks(db, query)).map((row) => row.slug);
  assert.deepEqual(await slugs({ title: "The Sunflowers", artist: "V. van Gogh" }), ["sunflowers-gogh"]);
  assert.equal((await slugs({ title: "sunflowers" })).length, 2);
  assert.deepEqual(await slugs({ title: "Irises", artist: "van Gogh" }), []);
});

test("nobody else can log, list, watch or import a work staff have not taken in, by its id or its address", async () => {
  const { db, ada, ben, work } = await adaAddsABronze();
  const known = await addWork(db, "known");
  const bens = await createSighting(db, { userId: ben, workId: known, seenOn: "2026-12-20" });

  assert.equal(await workFor(db, ben, work.id), undefined);
  assert.equal(await createSighting(db, { userId: ben, workId: work.id, seenOn: "2026-12-20" }), undefined);
  assert.equal(await changeSightingWork(db, bens.id, ben, work.id), undefined);
  const file = {
    format: EXPORT_FORMAT,
    user: { handle: "ben" },
    sightings: [
      {
        sighting_id: 1, seen_on: "2026-12-20", date_precision: "day", logged_at: "2026-12-20 10:00:00",
        title: "x", artist: "", venue: null, exhibition: null, rating_out_of_5: null, review: null,
        private_note: null, tags: "", encounter: "original", is_private: 0, wikidata_qid: null,
        met_object_id: null, verso_work_slug: work.slug,
      },
    ],
  };
  const imported = await importSightings(db, ben, file);
  assert.deepEqual([imported.added, imported.unknown.length], [0, 1], JSON.stringify(imported));
  assert.equal(await count(db, "sightings WHERE user_id = ? AND work_id = ?", ben, work.id), 0);

  // It is still Ada's, and it is everybody's once staff add it.
  assert.equal(await workFor(db, ada, work.id), work.id);
  await db.prepare("UPDATE work_requests SET status = 'added' WHERE work_id = ?").run(work.id);
  assert.equal(await workFor(db, ben, work.id), work.id);
});

test("logging a work that does not exist is refused, not an error the phone retries for ever", async () => {
  const db = await testDb();
  const ada = await addUser(db, "ada");
  assert.equal(await createSighting(db, { userId: ada, workId: 987654, seenOn: "2026-12-20" }), undefined);
  assert.equal(await workFor(db, ada, Number.NaN), undefined);
});

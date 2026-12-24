import test from "node:test";
import assert from "node:assert/strict";
import { createSighting } from "../src/lib/domain/sighting-store.mjs";
import { EXPORT_FORMAT, exportRows, importSightings } from "../src/lib/domain/export-store.mjs";
import { mergeWork } from "../src/lib/domain/reconciliation.mjs";
import { addUser, addVenue, addWork, testDb } from "./helpers.mjs";

/** A small catalogue, a member with a diary to move, and an empty account to move it into. */
async function world() {
  const db = await testDb();
  const met = await addVenue(db, "met", { name: "The Met Fifth Avenue" });
  const cloisters = await addVenue(db, "cloisters", { name: "The Met Cloisters" });
  const works = [
    await addWork(db, "sunflowers", { title: "Sunflowers", artist: "Vincent van Gogh", qid: "Q1" }),
    await addWork(db, "irises", { title: "Irises", artist: "Vincent van Gogh", accession: "58.187" }),
    await addWork(db, "footed-bowl", { title: "Footed Bowl" }),
  ];
  const show = (
    await db
      .prepare("INSERT INTO exhibitions (slug, venue_id, title) VALUES ('cypresses', ?, 'Van Gogh''s Cypresses') RETURNING id")
      .get(met)
  ).id;
  const from = await addUser(db, "priya");
  const into = await addUser(db, "priya-again");
  return { db, met, cloisters, works, show, from, into };
}

/** What /api/export?format=json hands a member, after a trip through a file. */
async function fileOf(db, userId, handle) {
  return JSON.parse(
    JSON.stringify({
      format: EXPORT_FORMAT,
      exported_at: "2026-12-14T00:00:00.000Z",
      user: { handle },
      sightings: await exportRows(db, userId),
    }),
  );
}

async function log(db, userId, workId, extra = {}) {
  const { loggedAt = "2021-03-04 05:06:07", ...input } = extra;
  const sighting = await createSighting(db, { userId, workId, ...input });
  await db.prepare("UPDATE sightings SET created_at = ? WHERE id = ?").run(loggedAt, sighting.id);
  return sighting;
}

/** A diary as its owner reads it: what each row says, apart from its number here and how it got in. */
async function diary(db, userId) {
  return (await exportRows(db, userId)).map(({ sighting_id: _id, source: _source, tags, ...row }) => ({
    ...row,
    tags: tags ? tags.split(" ").sort().join(" ") : null,
  }));
}

const count = async (db, table) => (await db.prepare(`SELECT count(*)::integer AS n FROM ${table}`).get()).n;

function seeded(seed) {
  const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = (list) => list[Math.floor(next() * list.length)];
  return { next, pick };
}

test("any diary sent out of one account and into another reads the same there, and a second import adds nothing", async () => {
  const { next, pick } = seeded(7);
  for (let round = 0; round < 25; round++) {
    const { db, met, cloisters, works, show, from, into } = await world();
    const size = 1 + Math.floor(next() * 10);
    for (let n = 0; n < size; n++) {
      const venueId = pick([met, cloisters, null]);
      const seenOn = pick([null, `20${10 + Math.floor(next() * 16)}-0${1 + Math.floor(next() * 9)}-1${Math.floor(next() * 10)}`]);
      await log(db, from, pick(works), {
        venueId,
        exhibitionId: venueId === met && next() < 0.5 ? show : null,
        seenOn,
        datePrecision: seenOn ? pick(["day", "month", "year"]) : "unknown",
        rating: pick([null, 1 + Math.floor(next() * 10)]),
        review: pick([null, "The yellow is louder in person", "  ", "Smaller than\nthe postcard — “really”"]),
        privateNote: pick([null, "with Sam"]),
        tags: pick([[], ["yellow"], ["close-looking", "with-sam", "yellow"]]),
        encounter: pick(["original", "original", "reproduction"]),
        isPrivate: next() < 0.3,
        source: pick(["capture", "search", "backfill"]),
        loggedAt: `201${Math.floor(next() * 10)}-11-2${Math.floor(next() * 9)} 0${Math.floor(next() * 10)}:15:00`,
      });
    }
    const file = await fileOf(db, from, "priya");

    assert.deepEqual(await importSightings(db, into, file), { added: size, already: 0, unknown: [] });
    assert.deepEqual(await diary(db, into), await diary(db, from), `round ${round}`);

    assert.deepEqual(await importSightings(db, into, file), { added: 0, already: size, unknown: [] });
    assert.deepEqual(await diary(db, into), await diary(db, from), `round ${round}, second import`);
    await db.close();
  }
});

test("a member's own export, imported into the diary it came from, adds nothing", async () => {
  const { db, met, works, from } = await world();
  await log(db, from, works[0], { venueId: met, seenOn: "2019-05-05", rating: 8 });
  await log(db, from, works[1]);
  const before = await diary(db, from);

  assert.deepEqual(await importSightings(db, from, await fileOf(db, from, "priya")), { added: 0, already: 2, unknown: [] });
  assert.deepEqual(await diary(db, from), before);
  await db.close();
});

test("a diary that went to another account and came back adds nothing, and brings back what was added there", async () => {
  const { db, works, from, into } = await world();
  await log(db, from, works[0], { seenOn: "2019-05-05" });
  await importSightings(db, into, await fileOf(db, from, "priya"));
  await log(db, into, works[2], { seenOn: "2020-01-01", loggedAt: "2020-01-01 10:00:00" });

  assert.deepEqual(await importSightings(db, from, await fileOf(db, into, "priya-again")), { added: 1, already: 1, unknown: [] });
  assert.deepEqual((await diary(db, from)).map((row) => row.title), ["Sunflowers", "Footed Bowl"]);
  await db.close();
});

test("two sightings of one work synced in the same second both make the trip, once", async () => {
  const { db, works, from, into } = await world();
  await log(db, from, works[0], { seenOn: "2019-05-05", rating: 6 });
  await log(db, from, works[0], { seenOn: "2019-05-05", rating: 9 });
  const file = await fileOf(db, from, "priya");

  assert.deepEqual(await importSightings(db, into, file), { added: 2, already: 0, unknown: [] });
  assert.deepEqual(await importSightings(db, into, file), { added: 0, already: 2, unknown: [] });
  assert.deepEqual(await diary(db, into), await diary(db, from));

  // A diary that holds one of the two gains only the other.
  const half = await addUser(db, "tom");
  await importSightings(db, half, { ...file, sightings: file.sightings.slice(0, 1) });
  assert.deepEqual(await importSightings(db, half, file), { added: 1, already: 1, unknown: [] });
  await db.close();
});

test("a Wikidata id that two works here share is not taken as an address", async () => {
  const { db, works, from, into } = await world();
  await addWork(db, "sunflowers-copy", { title: "Sunflowers (second row)", qid: "Q1" });
  await log(db, from, works[0]);
  const file = await fileOf(db, from, "priya");
  file.sightings[0].verso_work_slug = "sunflowers-on-another-server";

  assert.deepEqual(await importSightings(db, into, file), {
    added: 0,
    already: 0,
    unknown: [{ title: "Sunflowers", artist: "Vincent van Gogh" }],
  });
  await db.close();
});

test("an imported sighting is marked as imported and stays in the importer's own diary", async () => {
  const { db, works, from, into } = await world();
  await log(db, from, works[0]);

  await importSightings(db, into, await fileOf(db, from, "priya"));

  assert.deepEqual(
    await db.prepare("SELECT user_id, source FROM sightings ORDER BY id").all(),
    [
      { user_id: from, source: "search" },
      { user_id: into, source: "import" },
    ],
  );
  await db.close();
});

test("an import tells no watcher and is no evidence of where a work hangs", async () => {
  const { db, met, works, from, into } = await world();
  const sighting = await log(db, from, works[0], { venueId: met, seenOn: "2019-05-05" });
  const file = await fileOf(db, from, "priya");
  // The diary's own sighting made a display and told nobody; clear it to see what the import alone does.
  await db.prepare("DELETE FROM sightings WHERE id = ?").run(sighting.id);
  await db.prepare("DELETE FROM displays").run();
  const watcher = await addUser(db, "tom");
  await db.prepare("INSERT INTO watchlist (user_id, work_id) VALUES (?, ?)").run(watcher, works[0]);

  assert.deepEqual(await importSightings(db, into, file), { added: 1, already: 0, unknown: [] });

  assert.equal(await count(db, "displays"), 0);
  assert.equal(await count(db, "notifications"), 0);
  // The same sighting logged today does both, so the two counts above are the import's doing.
  await createSighting(db, { userId: into, workId: works[0], venueId: met, seenOn: "2026-12-14" });
  assert.equal(await count(db, "displays"), 1);
  assert.equal(await count(db, "notifications"), 1);
  await db.close();
});

test("a work this catalogue does not have is named and left out, and the rest of the file still lands", async () => {
  const { db, works, from, into } = await world();
  await log(db, from, works[0], { seenOn: "2019-05-05" });
  await log(db, from, works[2], { seenOn: "2019-05-06" });
  const file = await fileOf(db, from, "priya");
  file.sightings[1].verso_work_slug = "a-bowl-from-somewhere-else";

  assert.deepEqual(await importSightings(db, into, file), {
    added: 1,
    already: 0,
    unknown: [{ title: "Footed Bowl", artist: "" }],
  });
  assert.deepEqual((await diary(db, into)).map((row) => row.title), ["Sunflowers"]);
  await db.close();
});

test("a work is found by what it was reconciled against when its address here is different", async () => {
  const { db, works, from, into } = await world();
  await db
    .prepare("INSERT INTO work_identifiers (work_id, scheme, value) VALUES (?, 'met_object_id', '436524')")
    .run(works[1]);
  await log(db, from, works[0], { seenOn: "2019-05-05" });
  await log(db, from, works[1], { seenOn: "2019-05-06" });
  const file = await fileOf(db, from, "priya");
  for (const row of file.sightings) row.verso_work_slug = `${row.verso_work_slug}-on-another-server`;

  assert.deepEqual(await importSightings(db, into, file), { added: 2, already: 0, unknown: [] });
  assert.deepEqual((await diary(db, into)).map((row) => row.title), ["Sunflowers", "Irises"]);
  await db.close();
});

test("a work merged into another since the export still receives its sightings", async () => {
  const { db, works, from, into } = await world();
  const duplicate = await addWork(db, "sunflowers-2", { title: "Sunflowers (duplicate row)" });
  await log(db, from, duplicate, { seenOn: "2019-05-05" });
  const file = await fileOf(db, from, "priya");
  await mergeWork(db, duplicate, works[0]);

  assert.deepEqual(await importSightings(db, into, file), { added: 1, already: 0, unknown: [] });
  assert.deepEqual(
    await db.prepare("SELECT work_id FROM sightings WHERE user_id = ?").all(into),
    [{ work_id: works[0] }],
  );
  await db.close();
});

test("files from two accounts that number their sightings alike both land in one diary", async () => {
  const { db, works, from, into } = await world();
  const other = await addUser(db, "tom");
  await log(db, from, works[0]);
  const first = await fileOf(db, from, "priya");
  const second = { ...first, user: { handle: "tom" }, sightings: [{ ...first.sightings[0], verso_work_slug: "irises" }] };
  assert.equal(first.sightings[0].sighting_id, second.sightings[0].sighting_id);

  await importSightings(db, into, first);
  assert.deepEqual(await importSightings(db, into, second), { added: 1, already: 0, unknown: [] });
  assert.equal((await diary(db, into)).length, 2);
  assert.equal((await diary(db, other)).length, 0);
  await db.close();
});

test("a file that is not a Verso export is refused and writes nothing", async () => {
  const { db, works, from, into } = await world();
  await log(db, from, works[0]);
  const file = await fileOf(db, from, "priya");
  const refused = [
    null,
    "a string",
    [],
    {},
    { ...file, format: "verso-export/2" },
    { ...file, user: {} },
    { ...file, sightings: "many" },
    { ...file, sightings: [{ ...file.sightings[0], rating_out_of_5: 9 }] },
    { ...file, sightings: [{ ...file.sightings[0], rating_out_of_5: 0.3 }] },
    { ...file, sightings: [{ ...file.sightings[0], logged_at: "yesterday" }] },
    { ...file, sightings: [{ ...file.sightings[0], logged_at: "2021-02-30 10:00:00" }] },
    { ...file, sightings: [{ ...file.sightings[0], logged_at: "2021-03-04 25:00:00" }] },
    { ...file, sightings: [{ ...file.sightings[0], logged_at: "2999-01-01 00:00:00" }] },
    { ...file, sightings: [{ ...file.sightings[0], seen_on: "2019-02-30" }] },
    { ...file, sightings: [{ ...file.sightings[0], encounter: "dreamt" }] },
    { ...file, sightings: [file.sightings[0], { ...file.sightings[0], seen_on: "05/05/2019" }] },
  ];

  for (const [index, bad] of refused.entries()) {
    const result = await importSightings(db, into, bad);
    assert.match(result.error ?? "", /not a Verso JSON export/, `file ${index}`);
  }
  assert.equal((await diary(db, into)).length, 0);
  await db.close();
});

test("no damage to a file makes an import fail half way: it is refused whole or accounted for row by row", async () => {
  const { next, pick } = seeded(11);
  const { db, met, works, from, into } = await world();
  for (const work of works) await log(db, from, work, { venueId: met, seenOn: "2019-05-05", rating: 7, tags: ["yellow"] });
  const good = await fileOf(db, from, "priya");
  const junk = [
    null, "", 0, -1, 1e99, 0.25, true, [], {}, "2026-13-45", "2019-02-30", "2021-13-45 99:99:99",
    "2021-02-30 10:00:00", "0000-01-01", "0000-01-01 00:00:00", "x".repeat(30_000),
    `nul${String.fromCharCode(0)}byte`, String.fromCharCode(0xd800), "'; DROP TABLE sightings; --",
  ];

  for (let round = 0; round < 400; round++) {
    const file = structuredClone(good);
    const row = pick(file.sightings);
    const target = pick([row, row, row, file, file.user]);
    target[pick(Object.keys(target))] = pick(junk);
    const before = (await diary(db, into)).length;

    const result = await importSightings(db, into, file);

    const after = (await diary(db, into)).length;
    if (result.error) {
      assert.equal(after, before, `round ${round}: a refused file wrote rows`);
    } else {
      assert.equal(result.added + result.already + result.unknown.length, file.sightings.length, `round ${round}`);
      assert.equal(after, before + result.added, `round ${round}`);
    }
  }
  assert.equal(await count(db, "sightings WHERE user_id <> " + into), works.length);
  // Every query that orders a feed or counts a month casts these two columns.
  await db.prepare("SELECT max(created_at::timestamp), max(seen_on::date) FROM sightings").get();
  await db.close();
});

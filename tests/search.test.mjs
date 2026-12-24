import test from "node:test";
import assert from "node:assert/strict";
import {
  WORK_MATCH,
  ftsQuery,
  searchLists,
  searchPeople,
  searchReviews,
} from "../src/lib/domain/search-store.mjs";
import { readFileSync } from "node:fs";
import { addUser, addWork, testDb } from "./helpers.mjs";

/** Slugs of the works a query finds, through the clause the search page uses. */
async function worksFor(db, query) {
  const rows = await db
    .prepare(`SELECT w.slug FROM works w WHERE ${WORK_MATCH} ORDER BY w.slug`)
    .all(ftsQuery(query));
  return rows.map((row) => row.slug);
}

test("a work is found whether or not the query has its accents", async () => {
  const db = await testDb();
  await addWork(db, "elegie", { title: "Élégie", artist: "Käthe Müller" });
  await addWork(db, "cafe", { title: "Cafe Terrace", artist: "Vincent van Gogh" });

  assert.deepEqual(await worksFor(db, "elegie"), ["elegie"]);
  assert.deepEqual(await worksFor(db, "ÉLÉGIE"), ["elegie"]);
  assert.deepEqual(await worksFor(db, "kathe muller"), ["elegie"]);
  assert.deepEqual(await worksFor(db, "café"), ["cafe"]);
  await db.close();
});

test("an article in front of the query does not hide a title catalogued without it", async () => {
  const db = await testDb();
  await addWork(db, "night-watch", { title: "Night Watch" });
  await addWork(db, "harvesters", { title: "The Harvesters" });
  await addWork(db, "the", { title: "The" });

  assert.deepEqual(await worksFor(db, "the night watch"), ["night-watch"]);
  assert.deepEqual(await worksFor(db, "La Night Watch"), ["night-watch"]);
  assert.deepEqual(await worksFor(db, "harvesters"), ["harvesters"]);
  // The rest of the query still has to match, and an article alone is a query.
  assert.deepEqual(await worksFor(db, "the day watch"), []);
  assert.deepEqual(await worksFor(db, "the"), ["harvesters", "the"]);
  await db.close();
});

test("a database made before the change searches the same way after its next boot", async () => {
  const db = await testDb();
  // As it was: a column called search that kept the accents.
  await db.exec(`
    ALTER TABLE works DROP COLUMN search_text;
    ALTER TABLE works ADD COLUMN search tsvector
      GENERATED ALWAYS AS (to_tsvector('simple', coalesce(title, ''))) STORED;
    CREATE INDEX idx_works_search ON works USING gin(search);`);
  await addWork(db, "elegie", { title: "Élégie" });

  // Every boot applies the whole schema again.
  await db.exec(readFileSync("src/lib/db/schema.sql", "utf8"));
  await db.exec(readFileSync("src/lib/db/schema.sql", "utf8"));

  assert.deepEqual(await worksFor(db, "elegie"), ["elegie"]);
  const columns = await db
    .prepare("SELECT column_name FROM information_schema.columns WHERE table_name = 'works' AND column_name LIKE 'search%'")
    .all();
  assert.deepEqual(columns, [{ column_name: "search_text" }]);
  await db.close();
});

test("a boot that finds the search column in place takes no lock that stops reads of the works", async () => {
  const db = await testDb();
  const schema = readFileSync("src/lib/db/schema.sql", "utf8");

  // A lock is held to the end of its transaction, so it can be read back there.
  const locks = await db.transaction(async (tx) => {
    await tx.exec(schema);
    return tx
      .prepare(
        `SELECT l.mode FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
          WHERE c.relname = 'works' AND l.mode = 'AccessExclusiveLock'`,
      )
      .all();
  });

  assert.deepEqual(locks, [], "wrap a change to the works table in a check that it is still needed");
  await db.close();
});

test("no string of characters makes a search fail", async () => {
  const db = await testDb();
  const pieces = [..."ab\u00e9 \u00f1-_.,;:!?'\"`()[]{}<>|&*\\/+=~^%$#@0 9\t\n", "\u0301", "\u{1F600}", "\0", "the", "<->", ":*", ":A", "''"];
  // A fixed sequence, so a failure can be run again.
  let seed = 42;
  const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

  for (let round = 0; round < 1000; round++) {
    const typed = Array.from({ length: 1 + Math.floor(next() * 12) }, () => pieces[Math.floor(next() * pieces.length)]).join("");
    try {
      await worksFor(db, typed);
      await searchPeople(db, null, typed);
    } catch (error) {
      assert.fail(`${JSON.stringify(typed)} failed: ${error.message}`);
    }
  }
  await db.close();
});

test("anything typed is a search and never a syntax error", async () => {
  const db = await testDb();
  await addWork(db, "sunflowers", { title: "Sunflowers", artist: "Vincent van Gogh" });

  for (const typed of [`van "gogh" & (sun`, "sun:* | !x", "gogh\\", "'); DROP TABLE works; --", "a & b | c"]) {
    await worksFor(db, typed);
  }
  assert.deepEqual(await worksFor(db, `van "gogh" & (sun`), ["sunflowers"]);
  assert.equal(ftsQuery("  "), null);
  assert.equal(ftsQuery("&|!"), null);
  await db.close();
});

/** Four people with something to find, and the ways each can be out of a stranger's reach. */
async function people() {
  const db = await testDb();
  const me = await addUser(db, "me");
  const zoe = await addUser(db, "zoe", { displayName: "Zoë Brontë" });
  const hidden = await addUser(db, "bronte-private", { displayName: "Brontë Private", isPrivate: true });
  const blockedByMe = await addUser(db, "bronte-blocked", { displayName: "Brontë Blocked" });
  const blockedMe = await addUser(db, "bronte-blocker", { displayName: "Brontë Blocker" });
  await db
    .prepare("INSERT INTO blocks (blocker_id, blocked_id) VALUES (?, ?), (?, ?)")
    .run(me, blockedByMe, blockedMe, me);
  return { db, me, zoe, hidden, blockedByMe, blockedMe };
}

test("people are found by handle or name, and never a private account or one across a block", async () => {
  const { db, me } = await people();

  assert.deepEqual((await searchPeople(db, me, "bronte")).map((person) => person.handle), ["zoe"]);
  assert.deepEqual((await searchPeople(db, me, "Zoë")).map((person) => person.handle), ["zoe"]);
  assert.deepEqual((await searchPeople(db, me, "zoe bronte")).map((person) => person.handle), ["zoe"]);
  assert.deepEqual(await searchPeople(db, me, "zoe austen"), []);
  // Signed out there is nobody to have blocked; the private account stays out.
  assert.deepEqual(
    (await searchPeople(db, null, "bronte")).map((person) => person.handle),
    ["bronte-blocked", "bronte-blocker", "zoe"],
  );
  await db.close();
});

test("lists are found by title or description, and never a private list or one whose owner is out of reach", async () => {
  const { db, me, zoe, hidden, blockedByMe, blockedMe } = await people();
  const add = (userId, slug, title, isPublic = 1, description = "") =>
    db
      .prepare("INSERT INTO lists (user_id, slug, title, description, is_public) VALUES (?,?,?,?,?)")
      .run(userId, slug, title, description, isPublic);
  await add(zoe, "blue", "Blue périod");
  await add(zoe, "rooms", "Quiet rooms", 1, "Mostly from the blue period");
  await add(zoe, "secret", "Blue period, secret", 0);
  await add(hidden, "theirs", "Blue period, private account");
  await add(blockedByMe, "b1", "Blue period, blocked");
  await add(blockedMe, "b2", "Blue period, blocker");

  const found = await searchLists(db, me, "blue period");
  assert.deepEqual(found.map((list) => list.slug).sort(), ["blue", "rooms"]);
  assert.equal(found[0].handle, "zoe");
  await db.close();
});

test("reviews are found by their text, and never one a stranger may not read", async () => {
  const { db, me, zoe, hidden, blockedByMe, blockedMe } = await people();
  const work = await addWork(db, "water-lilies", { title: "Water Lilies" });
  const add = async (userId, review, extra = {}) =>
    (
      await db
        .prepare(
          `INSERT INTO sightings (user_id, work_id, seen_on, review, review_public, is_private)
           VALUES (?,?,'2026-05-01',?,?,?) RETURNING id`,
        )
        .get(userId, work, review, extra.reviewPublic ?? 1, extra.isPrivate ?? 0)
    ).id;
  const open = await add(zoe, "The light is extraordinàry in person");
  await add(zoe, "Extraordinary, but only for me", { reviewPublic: 0 });
  await add(zoe, "Extraordinary and private", { isPrivate: 1 });
  const upheld = await add(zoe, "Extraordinary and reported");
  await db
    .prepare("INSERT INTO reports (reporter_id, subject_type, subject_id, reason, status) VALUES (?, 'sighting', ?, 'spam', 'actioned')")
    .run(me, upheld);
  await add(hidden, "Extraordinary, private account");
  await add(blockedByMe, "Extraordinary, blocked");
  await add(blockedMe, "Extraordinary, blocker");

  const found = await searchReviews(db, me, "extraordinary");
  assert.deepEqual(found.map((review) => review.id), [open]);
  assert.equal(found[0].handle, "zoe");
  assert.equal(found[0].work_slug, "water-lilies");
  assert.deepEqual(await searchReviews(db, me, "water lilies"), [], "a review is matched on its own words, not the work's");
  await db.close();
});

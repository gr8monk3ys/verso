import test from "node:test";
import assert from "node:assert/strict";
import { createSighting } from "../src/lib/domain/sighting-store.mjs";
import { feed, interestsOf, isInterested, toggleInterest } from "../src/lib/domain/feed-store.mjs";
import { addUser, addVenue, addWork, testDb } from "./helpers.mjs";

/** Two artists, two venues, a viewer and a stranger the viewer does not follow. */
async function world() {
  const db = await testDb();
  const met = await addVenue(db, "met", { name: "The Met Fifth Avenue" });
  const cloisters = await addVenue(db, "cloisters", { name: "The Met Cloisters" });
  const sunflowers = await addWork(db, "sunflowers", { title: "Sunflowers", artist: "Vincent van Gogh" });
  const dancers = await addWork(db, "dancers", { title: "Dancers", artist: "Edgar Degas" });
  const bowl = await addWork(db, "footed-bowl", { title: "Footed Bowl" });
  const vanGogh = await addArtist(db, "vincent-van-gogh", "Vincent van Gogh", [sunflowers]);
  const degas = await addArtist(db, "edgar-degas", "Edgar Degas", [dancers]);
  const viewer = await addUser(db, "viewer");
  const stranger = await addUser(db, "stranger");
  return { db, met, cloisters, sunflowers, dancers, bowl, vanGogh, degas, viewer, stranger };
}

async function addArtist(db, slug, name, workIds) {
  const { id } = await db
    .prepare("INSERT INTO artists (slug, display_name) VALUES (?, ?) RETURNING id")
    .get(slug, name);
  for (const workId of workIds) {
    await db.prepare("INSERT INTO work_artists (work_id, artist_id) VALUES (?, ?)").run(workId, id);
  }
  return id;
}

const followPerson = (db, follower, followee) =>
  db.prepare("INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)").run(follower, followee);
const block = (db, blocker, blocked) =>
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id) VALUES (?, ?)").run(blocker, blocked);
const ids = (rows) => rows.map((row) => row.id);

test("a followed artist, venue or tag brings a stranger's sighting into the feed, once", async () => {
  const { db, met, sunflowers, dancers, bowl, viewer, stranger } = await world();
  const ofVanGogh = await createSighting(db, { userId: stranger, workId: sunflowers });
  const atTheMet = await createSighting(db, { userId: stranger, workId: bowl, venueId: met });
  const tagged = await createSighting(db, { userId: stranger, workId: dancers, tags: ["Close Looking"] });
  const everyWay = await createSighting(db, {
    userId: stranger,
    workId: sunflowers,
    venueId: met,
    tags: ["close-looking"],
  });
  assert.deepEqual(await feed(db, viewer), []);

  assert.equal(await toggleInterest(db, viewer, "artist", "vincent-van-gogh"), true);
  assert.deepEqual(ids(await feed(db, viewer)).sort(), [ofVanGogh.id, everyWay.id].sort());

  assert.equal(await toggleInterest(db, viewer, "venue", "met"), true);
  assert.equal(await toggleInterest(db, viewer, "tag", "Close Looking"), true);
  await followPerson(db, viewer, stranger);
  assert.deepEqual(
    ids(await feed(db, viewer)).sort(),
    [ofVanGogh.id, atTheMet.id, tagged.id, everyWay.id].sort(),
  );

  const card = (await feed(db, viewer)).find((row) => row.id === everyWay.id);
  assert.equal(card.work_title, "Sunflowers");
  assert.equal(card.venue_slug, "met");
  assert.equal(card.handle, "stranger");
  assert.equal(card.tags, "close-looking");
  await db.close();
});

test("following is undone by following again, and a tag is followed in its stored form", async () => {
  const { db, sunflowers, viewer, stranger } = await world();
  await createSighting(db, { userId: stranger, workId: sunflowers, tags: ["close-looking"] });

  assert.equal(await toggleInterest(db, viewer, "tag", "  Close Looking "), true);
  assert.equal(await isInterested(db, viewer, "tag", "close-looking"), true);
  assert.equal((await feed(db, viewer)).length, 1);
  assert.equal(await toggleInterest(db, viewer, "tag", "close-looking"), false);
  assert.equal(await isInterested(db, viewer, "tag", "close-looking"), false);
  assert.deepEqual(await feed(db, viewer), []);
  await db.close();
});

test("only a real artist, venue or tag can be followed", async () => {
  const { db, viewer } = await world();
  assert.equal(await toggleInterest(db, viewer, "artist", "nobody-by-this-name"), null);
  assert.equal(await toggleInterest(db, viewer, "venue", "no-such-museum"), null);
  assert.equal(await toggleInterest(db, viewer, "tag", "!!!"), null);
  assert.equal(await toggleInterest(db, viewer, "work", "sunflowers"), null);
  assert.equal((await db.prepare("SELECT count(*)::integer AS n FROM interests").get()).n, 0);
  await db.close();
});

test("what a member follows is listed by name", async () => {
  const { db, viewer } = await world();
  await toggleInterest(db, viewer, "venue", "met");
  await toggleInterest(db, viewer, "artist", "edgar-degas");
  await toggleInterest(db, viewer, "tag", "quiet-rooms");
  assert.deepEqual(await interestsOf(db, viewer), [
    { kind: "artist", key: "edgar-degas", name: "Edgar Degas" },
    { kind: "tag", key: "quiet-rooms", name: "quiet-rooms" },
    { kind: "venue", key: "met", name: "The Met Fifth Avenue" },
  ]);
  await db.close();
});

test("a private sighting, a private member and a blocked member never arrive by any route", async () => {
  const { db, met, sunflowers, viewer, stranger } = await world();
  const hidden = await addUser(db, "hidden", { isPrivate: true });
  const blockedByViewer = await addUser(db, "blocked");
  const blocksViewer = await addUser(db, "blocker");
  await block(db, viewer, blockedByViewer);
  await block(db, blocksViewer, viewer);
  for (const [kind, key] of [["artist", "vincent-van-gogh"], ["venue", "met"], ["tag", "close-looking"]]) {
    await toggleInterest(db, viewer, kind, key);
  }
  const seen = { workId: sunflowers, venueId: met, tags: ["close-looking"] };
  await createSighting(db, { userId: stranger, ...seen, isPrivate: true });
  await createSighting(db, { userId: hidden, ...seen });
  await createSighting(db, { userId: blockedByViewer, ...seen });
  await createSighting(db, { userId: blocksViewer, ...seen });
  const own = await createSighting(db, { userId: viewer, ...seen });
  const open = await createSighting(db, { userId: stranger, ...seen });

  assert.deepEqual(ids(await feed(db, viewer)), [open.id]);
  assert.ok(own.id, "the viewer's own sighting is in their diary, not their feed");
  await db.close();
});

test("what another member follows does not fill this member's feed", async () => {
  const { db, met, sunflowers, viewer, stranger } = await world();
  const other = await addUser(db, "other");
  await createSighting(db, { userId: stranger, workId: sunflowers, venueId: met, tags: ["gold"] });
  for (const [kind, key] of [["artist", "vincent-van-gogh"], ["venue", "met"], ["tag", "gold"]]) {
    await toggleInterest(db, other, kind, key);
  }
  await followPerson(db, other, stranger);

  assert.equal((await feed(db, other)).length, 1);
  assert.deepEqual(await feed(db, viewer), []);
  assert.deepEqual(await interestsOf(db, viewer), []);
  await db.close();
});

test("an artist that has left the catalogue drops off the list of what is followed", async () => {
  const { db, viewer } = await world();
  await toggleInterest(db, viewer, "artist", "edgar-degas");
  await toggleInterest(db, viewer, "venue", "met");
  await db.prepare("DELETE FROM artists WHERE slug = 'edgar-degas'").run();

  assert.deepEqual(await interestsOf(db, viewer), [{ kind: "venue", key: "met", name: "The Met Fifth Avenue" }]);
  await db.close();
});

test("reviews only keeps sightings whose review the viewer may read", async () => {
  const { db, sunflowers, viewer, stranger } = await world();
  await toggleInterest(db, viewer, "artist", "vincent-van-gogh");
  await createSighting(db, { userId: stranger, workId: sunflowers, rating: 4 });
  const reviewed = await createSighting(db, { userId: stranger, workId: sunflowers, review: "The yellow hums." });
  const keptToSelf = await createSighting(db, { userId: stranger, workId: sunflowers, review: "Not for others." });
  await db.prepare("UPDATE sightings SET review_public = 0 WHERE id = ?").run(keptToSelf.id);

  assert.equal((await feed(db, viewer)).length, 3);
  assert.deepEqual(ids(await feed(db, viewer, { reviewsOnly: true })), [reviewed.id]);
  await db.close();
});

test("a venue narrows the feed to sightings made there", async () => {
  const { db, met, cloisters, sunflowers, viewer, stranger } = await world();
  await toggleInterest(db, viewer, "artist", "vincent-van-gogh");
  const atTheMet = await createSighting(db, { userId: stranger, workId: sunflowers, venueId: met, review: "Loud." });
  await createSighting(db, { userId: stranger, workId: sunflowers, venueId: cloisters });
  await createSighting(db, { userId: stranger, workId: sunflowers });
  const bare = await createSighting(db, { userId: stranger, workId: sunflowers, venueId: met });

  assert.deepEqual(ids(await feed(db, viewer, { venue: "met" })).sort(), [atTheMet.id, bare.id].sort());
  assert.deepEqual(ids(await feed(db, viewer, { venue: "met", reviewsOnly: true })), [atTheMet.id]);
  assert.deepEqual(await feed(db, viewer, { venue: "no-such-museum" }), []);
  await db.close();
});

function seeded(seed) {
  const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = (list) => list[Math.floor(next() * list.length)];
  return { next, pick };
}

test("for random worlds the feed is exactly what the rules say, newest day first, in pages", async () => {
  for (let round = 0; round < 20; round++) {
    const random = seeded(round + 1);
    const maybe = (chance) => random.next() < chance;
    const { db, met, cloisters, sunflowers, dancers, bowl, viewer } = await world();
    const artistOf = new Map([[sunflowers, "vincent-van-gogh"], [dancers, "edgar-degas"]]);
    const venueSlug = new Map([[met, "met"], [cloisters, "cloisters"]]);
    const tags = ["close-looking", "quiet-rooms", "gold"];

    const people = [];
    for (let index = 0; index < 5; index++) {
      const person = { id: await addUser(db, `person${index}`, { isPrivate: maybe(0.2) }) };
      person.isPrivate = (await db.prepare("SELECT is_private FROM users WHERE id = ?").get(person.id)).is_private === 1;
      person.followed = maybe(0.3);
      person.blocked = maybe(0.15);
      if (person.followed) await followPerson(db, viewer, person.id);
      if (person.blocked) await (maybe(0.5) ? block(db, viewer, person.id) : block(db, person.id, viewer));
      people.push(person);
    }
    const followed = { artist: new Set(), venue: new Set(), tag: new Set() };
    for (const [kind, keys] of [["artist", [...artistOf.values()]], ["venue", [...venueSlug.values()]], ["tag", tags]]) {
      for (const key of keys) {
        if (maybe(0.4)) {
          followed[kind].add(key);
          await toggleInterest(db, viewer, kind, key);
        }
      }
    }

    const expected = [];
    const reviewedIds = new Set();
    const atTheMet = new Set();
    for (let index = 0; index < 30; index++) {
      const owner = maybe(0.15) ? { id: viewer, self: true } : random.pick(people);
      const workId = random.pick([sunflowers, dancers, bowl]);
      const venueId = random.pick([met, cloisters, null]);
      const sightingTags = tags.filter(() => maybe(0.25));
      const isPrivate = maybe(0.15);
      const review = maybe(0.4) ? `Review ${index}` : null;
      const sighting = await createSighting(db, { userId: owner.id, workId, venueId, tags: sightingTags, isPrivate, review });
      const day = String(1 + Math.floor(random.next() * 5)).padStart(2, "0");
      const loggedAt = `2026-03-${day} 10:00:${String(index).padStart(2, "0")}`;
      await db.prepare("UPDATE sightings SET created_at = ? WHERE id = ?").run(loggedAt, sighting.id);

      const wanted =
        owner.followed ||
        followed.artist.has(artistOf.get(workId)) ||
        followed.venue.has(venueSlug.get(venueId)) ||
        sightingTags.some((tag) => followed.tag.has(tag));
      if (wanted && !owner.self && !owner.isPrivate && !owner.blocked && !isPrivate) {
        expected.push({ id: sighting.id, day });
        if (review) reviewedIds.add(sighting.id);
        if (venueId === met) atTheMet.add(sighting.id);
      }
    }

    const whole = await feed(db, viewer, { limit: 100 });
    assert.deepEqual(ids(whole).sort((a, b) => a - b), expected.map((row) => row.id), `round ${round}`);
    const days = whole.map((row) => row.created_at.slice(8, 10));
    assert.deepEqual(days, [...days].sort().reverse(), `round ${round}: newest day first`);

    const paged = [];
    for (let offset = 0; ; offset += 4) {
      const page = await feed(db, viewer, { limit: 4, offset });
      paged.push(...page);
      if (page.length < 4) break;
    }
    assert.deepEqual(ids(paged), ids(whole), `round ${round}: pages add up to the whole, in order`);

    assert.deepEqual(
      ids(await feed(db, viewer, { limit: 100, reviewsOnly: true })).sort((a, b) => a - b),
      expected.map((row) => row.id).filter((id) => reviewedIds.has(id)),
      `round ${round}: reviews only`,
    );
    assert.deepEqual(
      ids(await feed(db, viewer, { limit: 100, venue: "met" })).sort((a, b) => a - b),
      expected.map((row) => row.id).filter((id) => atTheMet.has(id)),
      `round ${round}: at the Met`,
    );
    await db.close();
  }
});

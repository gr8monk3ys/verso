import test from "node:test";
import assert from "node:assert/strict";
import { changeSightingWork, createSighting, setTags } from "../src/lib/domain/sighting-store.mjs";
import { addUser, addVenue, addWork, testDb } from "./helpers.mjs";

/** A member who logged the wrong work at the Met, and the work they meant. */
async function mistake(extra = {}) {
  const db = await testDb();
  const venue = await addVenue(db, "met");
  const wrong = await addWork(db, "sunflowers", { title: "Sunflowers" });
  const right = await addWork(db, "irises", { title: "Irises" });
  const user = await addUser(db, "priya");
  const sighting = await createSighting(db, {
    userId: user,
    workId: wrong,
    venueId: venue,
    seenOn: "2026-05-05",
    rating: 4,
    review: "The yellow is louder in person",
    privateNote: "with Sam",
    clientUuid: "phone-1",
    ...extra,
  });
  await setTags(db, sighting.id, ["yellow"]);
  return { db, venue, wrong, right, user, sighting };
}

const sightingRow = (db, id) => db.prepare("SELECT * FROM sightings WHERE id = ?").get(id);
const displaysOf = (db, workId) =>
  db.prepare("SELECT venue_id, sighting_count, ended_on FROM displays WHERE work_id = ?").all(workId);

test("changing the work moves the sighting and keeps everything written on it", async () => {
  const { db, venue, right, user, sighting } = await mistake();

  const changed = await changeSightingWork(db, sighting.id, user, right);

  assert.equal(changed.work_id, right);
  const { work_id: _work, updated_at: _updated, ...before } = sighting;
  const { work_id: _nowWork, updated_at: _nowUpdated, ...after } = await sightingRow(db, sighting.id);
  assert.deepEqual(after, before);
  assert.deepEqual(
    await db.prepare("SELECT tag FROM sighting_tags WHERE sighting_id = ?").all(sighting.id),
    [{ tag: "yellow" }],
  );
  // The sighting is now evidence of where the right work hangs.
  assert.deepEqual(await displaysOf(db, right), [{ venue_id: venue, sighting_count: 1, ended_on: null }]);
  await db.close();
});

test("only the owner can change the work, and only to a work that exists", async () => {
  const { db, wrong, right, user, sighting } = await mistake();
  const stranger = await addUser(db, "mallory");

  assert.equal(await changeSightingWork(db, sighting.id, stranger, right), undefined);
  assert.equal(await changeSightingWork(db, sighting.id, user, 999_999), undefined);
  assert.equal(await changeSightingWork(db, 999_999, user, right), undefined);

  assert.equal((await sightingRow(db, sighting.id)).work_id, wrong);
  assert.deepEqual(await displaysOf(db, right), []);
  await db.close();
});

test("choosing the work the sighting already has changes nothing", async () => {
  const { db, wrong, user, sighting } = await mistake();

  const same = await changeSightingWork(db, sighting.id, user, wrong);

  assert.equal(same.updated_at, sighting.updated_at);
  assert.equal((await displaysOf(db, wrong))[0].sighting_count, 1, "the same visit is not counted twice");
  await db.close();
});

test("a favourite goes with the last sighting of its work, and stays while another remains", async () => {
  const { db, venue, wrong, right, user, sighting } = await mistake();
  const favourites = () =>
    db.prepare("SELECT work_id FROM favourites WHERE user_id = ? ORDER BY position").all(user);
  const other = await addWork(db, "wheatfield", { title: "Wheatfield" });
  await createSighting(db, { userId: user, workId: other, venueId: venue, seenOn: "2026-05-05" });
  const again = await createSighting(db, { userId: user, workId: wrong, venueId: venue, seenOn: "2026-06-01" });
  await db
    .prepare("INSERT INTO favourites (user_id, work_id, position) VALUES (?,?,1), (?,?,2)")
    .run(user, wrong, user, other);

  await changeSightingWork(db, sighting.id, user, right);
  assert.deepEqual(await favourites(), [{ work_id: wrong }, { work_id: other }]);

  await changeSightingWork(db, again.id, user, right);
  assert.deepEqual(await favourites(), [{ work_id: other }]);
  assert.equal((await db.prepare("SELECT position FROM favourites WHERE user_id = ?").get(user)).position, 1);
  await db.close();
});

test("the exhibition stays only if the new work is in it", async () => {
  const { db, venue, wrong, right, user } = await mistake();
  const show = (
    await db.prepare("INSERT INTO exhibitions (slug, venue_id, title) VALUES ('arles', ?, 'Arles') RETURNING id").get(venue)
  ).id;
  await db.prepare("INSERT INTO inclusions (exhibition_id, work_id) VALUES (?,?), (?,?)").run(show, wrong, show, right);
  const outside = await addWork(db, "bridge", { title: "The Bridge" });
  const atShow = await createSighting(db, {
    userId: user,
    workId: wrong,
    venueId: venue,
    exhibitionId: show,
    seenOn: "2026-05-06",
  });

  assert.equal((await changeSightingWork(db, atShow.id, user, right)).exhibition_id, show);
  assert.equal((await changeSightingWork(db, atShow.id, user, outside)).exhibition_id, null);
  await db.close();
});

test("someone watching the new work is told it is on display, once, and never for a reproduction", async () => {
  const { db, venue, right, user, sighting } = await mistake();
  const watcher = await addUser(db, "wen");
  await db.prepare("INSERT INTO watchlist (user_id, work_id) VALUES (?,?)").run(watcher, right);
  const alerts = async () =>
    (await db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ?").get(watcher)).n;
  const second = await createSighting(db, { userId: user, workId: sighting.work_id, venueId: venue, seenOn: "2026-05-07" });
  const copy = await createSighting(db, {
    userId: user,
    workId: sighting.work_id,
    venueId: venue,
    seenOn: "2026-05-08",
    encounter: "reproduction",
  });

  await changeSightingWork(db, copy.id, user, right);
  assert.equal(await alerts(), 0, "a reproduction says nothing about where the work is");
  assert.deepEqual(await displaysOf(db, right), []);

  await changeSightingWork(db, sighting.id, user, right);
  await changeSightingWork(db, second.id, user, right);
  assert.equal(await alerts(), 1);
  assert.equal((await displaysOf(db, right))[0].sighting_count, 2);
  await db.close();
});

test("a work id that has since been merged leads to the work that stayed", async () => {
  const { db, right, user, sighting } = await mistake();
  await db.prepare("INSERT INTO work_redirects (slug, old_id, work_id) VALUES ('irises-duplicate', 4000, ?)").run(right);

  assert.equal((await changeSightingWork(db, sighting.id, user, 4000)).work_id, right);
  await db.close();
});

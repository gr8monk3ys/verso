import test from "node:test";
import assert from "node:assert/strict";
import { editFromPhone, logFromPhone } from "../src/lib/domain/phone-store.mjs";
import { updateSighting } from "../src/lib/domain/sighting-store.mjs";
import { addUser, addVenue, addWork, testDb } from "./helpers.mjs";

async function fixture() {
  const db = await testDb();
  const venueId = await addVenue(db, "met");
  const workId = await addWork(db, "harvesters", { title: "The Harvesters" });
  const userId = await addUser(db, "priya");
  return { db, input: { clientUuid: "phone-1", userId, workId, venueId, seenOn: "2026-05-05", source: "capture" } };
}

const count = async (db, table) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()).n;
const stored = (db, id) => db.prepare("SELECT * FROM sightings WHERE id = ?").get(id);

test("the same upload twice is one sighting", async () => {
  const { db, input } = await fixture();
  const first = await logFromPhone(db, input);
  const again = await logFromPhone(db, input);
  assert.equal(again.id, first.id);
  assert.equal(await count(db, "sightings"), 1);
});

test("a late retry does not undo what was changed on the web since", async () => {
  const { db, input } = await fixture();
  const first = await logFromPhone(db, { ...input, rating: 4, review: "Small." });
  await updateSighting(db, first.id, input.userId, { rating: 9, review: "Larger every time." });
  const again = await logFromPhone(db, { ...input, rating: 4, review: "Small." });
  assert.equal(again.rating, 9);
  assert.equal(again.review, "Larger every time.");
});

test("another member's Client UUID is not a replay", async () => {
  const { db, input } = await fixture();
  const first = await logFromPhone(db, input);
  const other = await logFromPhone(db, { ...input, userId: await addUser(db, "tom") });
  assert.notEqual(other.id, first.id);
});

test("a work typed off the label is added once, with its sighting", async () => {
  const { db, input } = await fixture();
  const typed = { ...input, workId: undefined, missing: { title: "Lavender Mist", artist: "Jackson Pollock" } };
  const first = await logFromPhone(db, typed);
  const again = await logFromPhone(db, typed);
  assert.equal(again.id, first.id);
  assert.equal(await count(db, "works"), 2);
  assert.equal(await count(db, "work_requests"), 1);
  assert.equal((await stored(db, first.id)).venue_id, input.venueId);
});

test("a work nobody has is refused, and leaves nothing behind", async () => {
  const { db, input } = await fixture();
  assert.equal(await logFromPhone(db, { ...input, workId: 999 }), undefined);
  assert.equal(await count(db, "sightings"), 0);
});

test("a venue that has gone since does not hold the sighting back", async () => {
  const { db, input } = await fixture();
  const sighting = await logFromPhone(db, { ...input, venueId: 999 });
  assert.equal(sighting.venue_id, null);
});

test("web and phone can change different fields of one sighting", async () => {
  const { db, input } = await fixture();
  const { id } = await logFromPhone(db, input);
  await updateSighting(db, id, input.userId, { review: "From the web." });
  const result = await editFromPhone(db, id, input.userId, { base: { rating: null }, changes: { rating: 8 } });
  assert.deepEqual(result.clashes, []);
  assert.equal(result.sighting.rating, 8);
  assert.equal(result.sighting.review, "From the web.");
});

test("a field changed on both sides is left alone and named", async () => {
  const { db, input } = await fixture();
  const { id } = await logFromPhone(db, input);
  await updateSighting(db, id, input.userId, { rating: 3 });
  const result = await editFromPhone(db, id, input.userId, {
    base: { rating: null, review: null },
    changes: { rating: 8, review: "Mine." },
  });
  assert.deepEqual(result.clashes, ["rating"]);
  const row = await stored(db, id);
  assert.equal(row.rating, 3);
  assert.equal(row.review, null, "nothing is applied until the member has chosen");
});

test("an edit sent twice is not a clash with itself", async () => {
  const { db, input } = await fixture();
  const { id } = await logFromPhone(db, input);
  const edit = { base: { rating: null, review: null }, changes: { rating: 8, review: " Mine. " } };
  await editFromPhone(db, id, input.userId, edit);
  const again = await editFromPhone(db, id, input.userId, edit);
  assert.deepEqual(again.clashes, []);
  assert.equal(again.sighting.review, "Mine.");
});

test("a rating can be taken off again", async () => {
  const { db, input } = await fixture();
  const { id } = await logFromPhone(db, { ...input, rating: 8 });
  const result = await editFromPhone(db, id, input.userId, { base: { rating: 8 }, changes: { rating: null } });
  assert.equal(result.sighting.rating, null);
});

test("nobody edits another member's sighting", async () => {
  const { db, input } = await fixture();
  const { id } = await logFromPhone(db, input);
  const other = await addUser(db, "tom");
  assert.equal(await editFromPhone(db, id, other, { base: { rating: null }, changes: { rating: 1 } }), undefined);
  assert.equal((await stored(db, id)).rating, null);
});

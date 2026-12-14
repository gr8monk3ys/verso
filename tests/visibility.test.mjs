import test from "node:test";
import assert from "node:assert/strict";
import { changePassword, createResetToken, verifyResetToken } from "../src/lib/auth/reset.mjs";
import { hideSighting, report, resolveReport } from "../src/lib/domain/moderation.mjs";
import { PUBLIC_SIGHTINGS, canSeeSighting, createSighting } from "../src/lib/domain/sighting-store.mjs";
import { addComment, toggleLike } from "../src/lib/domain/social-store.mjs";
import { addUser, addVenue, addWork, testDb } from "./helpers.mjs";

/** One work, an owner who reviewed it, and a stranger. */
async function reviewed(options = {}) {
  const db = await testDb();
  const venue = await addVenue(db, "met");
  const work = await addWork(db, "harvesters");
  const owner = await addUser(db, "owner", { isPrivate: options.privateAccount });
  const stranger = await addUser(db, "stranger");
  const { id } = await createSighting(db, {
    userId: owner,
    workId: work,
    venueId: venue,
    seenOn: "2026-07-01",
    rating: 8,
    review: "The text nobody else should read.",
    isPrivate: options.privateSighting,
  });
  const publicRow = () => db.prepare(`SELECT * FROM ${PUBLIC_SIGHTINGS} s WHERE id = ?`).get(id);
  const count = async (table) =>
    (await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE sighting_id = ?`).get(id)).n;
  return { db, owner, stranger, id, publicRow, count };
}

test("a public sighting is public, review and all", async () => {
  const { publicRow } = await reviewed();
  assert.equal((await publicRow()).review, "The text nobody else should read.");
});

test("a private sighting is not public", async () => {
  const { publicRow } = await reviewed({ privateSighting: true });
  assert.equal(await publicRow(), undefined);
});

test("a private account's sightings are not public", async () => {
  const { publicRow } = await reviewed({ privateAccount: true });
  assert.equal(await publicRow(), undefined);
});

test("a hidden review keeps its sighting and rating public and loses its text", async () => {
  const { db, id, publicRow } = await reviewed();
  await hideSighting(db, id);
  const row = await publicRow();
  assert.equal(row.rating, 8);
  assert.equal(row.review, null);
});

/** A stranger reports the review and staff decide; returns nothing. */
async function reportAndResolve({ db, stranger, id }, status) {
  const staff = await addUser(db, "staff");
  await report(db, { reporterId: stranger, subjectType: "sighting", subjectId: id, reason: "spam" });
  const filed = await db.prepare("SELECT id FROM reports WHERE subject_id = ?").get(id);
  if (status === "actioned") await hideSighting(db, id);
  await resolveReport(db, filed.id, staff, status);
}

test("a review staff hid stays hidden when its owner switches it back on", async () => {
  const world = await reviewed();
  await reportAndResolve(world, "actioned");
  await world.db
    .prepare("UPDATE sightings SET review_public = 1 WHERE id = ? AND user_id = ?")
    .run(world.id, world.owner);
  const row = await world.publicRow();
  assert.equal(row.rating, 8);
  assert.equal(row.review, null);
});

test("a report staff dismissed hides nothing", async () => {
  const world = await reviewed();
  await reportAndResolve(world, "dismissed");
  assert.equal((await world.publicRow()).review, "The text nobody else should read.");
});

test("a private note is never public", async () => {
  const { db, id, publicRow } = await reviewed();
  await db.prepare("UPDATE sightings SET private_note = 'mine' WHERE id = ?").run(id);
  assert.equal((await publicRow()).private_note, null);
});

test("the owner can see their own sighting however private it is", async () => {
  const { db, owner, id } = await reviewed({ privateSighting: true, privateAccount: true });
  assert.equal(await canSeeSighting(db, owner, id), true);
});

test("nobody else can see a private sighting, a private account's sighting or one across a block", async () => {
  for (const options of [{ privateSighting: true }, { privateAccount: true }]) {
    const { db, stranger, id } = await reviewed(options);
    assert.equal(await canSeeSighting(db, stranger, id), false);
    assert.equal(await canSeeSighting(db, null, id), false);
  }
  for (const [blocker, blocked] of [["owner", "stranger"], ["stranger", "owner"]]) {
    const world = await reviewed();
    await world.db.prepare("INSERT INTO blocks (blocker_id, blocked_id) VALUES (?, ?)").run(world[blocker], world[blocked]);
    assert.equal(await canSeeSighting(world.db, world.stranger, world.id), false);
  }
  const open = await reviewed();
  assert.equal(await canSeeSighting(open.db, open.stranger, open.id), true);
  assert.equal(await canSeeSighting(open.db, null, open.id), true);
});

test("a like on a sighting the actor cannot see is refused", async () => {
  const { db, stranger, id, count } = await reviewed({ privateSighting: true });
  assert.equal(await toggleLike(db, stranger, id), false);
  assert.equal(await count("likes"), 0);
});

test("a comment on a sighting the actor cannot see is refused", async () => {
  const { db, stranger, id, count } = await reviewed({ privateAccount: true });
  await addComment(db, stranger, id, "I should not be able to say this.");
  assert.equal(await count("comments"), 0);
});

test("a like and a comment on a public sighting land and tell its owner", async () => {
  const { db, owner, stranger, id, count } = await reviewed();
  assert.equal(await toggleLike(db, stranger, id), true);
  await addComment(db, stranger, id, "Agreed.");
  assert.equal(await count("likes"), 1);
  assert.equal(await count("comments"), 1);
  const told = await db.prepare("SELECT kind FROM notifications WHERE user_id = ? ORDER BY id").all(owner);
  assert.deepEqual(told.map((row) => row.kind), ["like", "comment"]);
  assert.equal(await toggleLike(db, stranger, id), false);
  assert.equal(await count("likes"), 0);
});

test("changing a password kills a reset link issued before it", async () => {
  const db = await testDb();
  const user = await addUser(db, "priya");
  const issued = await createResetToken(db, "priya");
  assert.ok(await verifyResetToken(db, issued.token));
  await changePassword(db, user, "a-new-password");
  assert.equal(await verifyResetToken(db, issued.token), null);
});

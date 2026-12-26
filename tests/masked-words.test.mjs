import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { exportRows, EXPORT_FORMAT, importSightings } from "../src/lib/domain/export-store.mjs";
import { editFromPhone, logFromPhone } from "../src/lib/domain/phone-store.mjs";
import { updateSighting } from "../src/lib/domain/sighting-store.mjs";
import { addComment } from "../src/lib/domain/social-store.mjs";
import { maskWords } from "../src/lib/masked-words.mjs";
import { addUser, addWork, testDb } from "./helpers.mjs";

// The real list is slurs, kept as hashes. A made-up word proves the matching.
const words = new Set([createHash("sha256").update("grobble").digest("hex").slice(0, 16)]);
const mask = (text) => maskWords(text, words);

test("a word on the list never appears, however it is dressed up", () => {
  assert.equal(mask("You grobble."), "You ***.");
  assert.equal(mask("GROBBLES everywhere"), "*** everywhere");
  assert.equal(mask("gr0bbl3, gröbble, grooobble"), "***, ***, ***");
  assert.equal(mask("a_grobble-ish"), "a_***-ish");
});

test("everything else is left exactly as it was typed", () => {
  const review = "Degas, L’Étoile (1878) — grobbled by the light. Zürich, 5 stars!\n\nGo.";
  assert.equal(mask(review), review);
  assert.equal(mask(""), "");
  assert.equal(mask(undefined), "");
});

test("the real list leaves words from art and place names alone", () => {
  const text = "Niger, Nigeria, Dyck, raccoon, spice, Paquin, chinks of light, Van Dyke, suspicious, Kikugawa";
  assert.equal(maskWords(text), text);
});

// One word off the real list, so that this file does not spell it either.
const slur = Buffer.from("cmFnaGVhZA==", "base64").toString();

async function diary() {
  const db = await testDb();
  const userId = await addUser(db, "priya");
  const workId = await addWork(db, "harvesters");
  return { db, userId, input: { clientUuid: "phone-1", userId, workId, tags: ["small", slur] } };
}

test("a review is masked however it is written: logged, edited, sent from a phone or imported", async () => {
  const { db, userId, input } = await diary();
  const logged = await logFromPhone(db, { ...input, review: `Such a ${slur}.`, privateNote: slur });
  assert.equal(logged.review, "Such a ***.");
  assert.equal(logged.private_note, slur, "a private note is the member's own");
  const tags = await db.prepare("SELECT tag FROM sighting_tags WHERE sighting_id = ?").all(logged.id);
  assert.deepEqual(tags.map((row) => row.tag), ["small"]);

  assert.equal((await updateSighting(db, logged.id, userId, { review: `${slur}s all` })).review, "*** all");

  const change = { base: { review: "*** all" }, changes: { review: `Two ${slur}s` } };
  assert.deepEqual((await editFromPhone(db, logged.id, userId, change)).clashes, []);
  const again = await editFromPhone(db, logged.id, userId, change);
  assert.deepEqual(again.clashes, [], "the same edit sent twice is not a clash");
  assert.equal(again.sighting.review, "Two ***");

  const file = { format: EXPORT_FORMAT, exported_at: "2026-12-14T00:00:00.000Z", user: { handle: "priya" }, sightings: await exportRows(db, userId) };
  file.sightings[0].review = `A ${slur}`;
  const into = await addUser(db, "tom");
  await importSightings(db, into, JSON.parse(JSON.stringify(file)));
  assert.equal((await db.prepare("SELECT review FROM sightings WHERE user_id = ?").get(into)).review, "A ***");
});

test("a reply is masked", async () => {
  const { db, userId, input } = await diary();
  const { id } = await logFromPhone(db, input);
  await addComment(db, userId, id, `Hello ${slur}`);
  assert.equal((await db.prepare("SELECT body FROM comments").get()).body, "Hello ***");
});

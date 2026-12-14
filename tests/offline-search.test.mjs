import test from "node:test";
import assert from "node:assert/strict";
import { searchOffline } from "../src/lib/offline/search.mjs";

const work = (id, title, artist = "Unattributed") => ({
  id,
  title,
  haystack: `${title} ${artist}`.toLowerCase(),
});

/** A venue's list in title order, as the catalogue sends it. */
const MET = [
  ...Array.from({ length: 30 }, (_, i) => work(i, `Cup and saucer ${i}`, "The Sèvres Manufactory")),
  work(100, "Study for The Actor"),
  work(101, "The Actor"),
  work(102, "The Actor's Mask"),
  work(103, "Vase", "The Factory of Actors"),
];

const titles = (found) => found.map((entry) => entry.title);

test("a work is found by its own title however many others contain the same letters", () => {
  // "the" and "actor" both sit inside "The Sèvres Manufactory".
  assert.equal(searchOffline(MET, "The Actor", 8)[0].title, "The Actor");
});

test("titles that match come before works that only match across title and artist", () => {
  assert.deepEqual(titles(searchOffline(MET, "the actor", 4)), [
    "The Actor",
    "The Actor's Mask",
    "Study for The Actor",
    "Cup and saucer 0",
  ]);
});

test("within one kind of match the catalogue's order is kept, and every word must match", () => {
  assert.deepEqual(titles(searchOffline(MET, "saucer manufactory", 3)), [
    "Cup and saucer 0",
    "Cup and saucer 1",
    "Cup and saucer 2",
  ]);
  assert.deepEqual(searchOffline(MET, "saucer picasso"), []);
});

test("an empty query is the start of the list", () => {
  assert.deepEqual(titles(searchOffline(MET, "  ", 2)), ["Cup and saucer 0", "Cup and saucer 1"]);
});

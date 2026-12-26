import assert from "node:assert/strict";
import test from "node:test";
import { call, inWords, joined, Refused, screenFor } from "../src/core/online.ts";
import { NoSignal, SignedOut, type Reply } from "../src/core/sync.ts";
import { ME, MET, newStore, work } from "./helpers.ts";

const answering = (reply: Reply | Error) => ({
  send: async () => {
    if (reply instanceof Error) throw reply;
    return reply;
  },
});
const get = (reply: Reply | Error) => call(answering(reply), "GET", "/feed");

test("an answer is believed only when it is Verso's", async () => {
  assert.deepEqual(await get({ status: 200, body: { posts: [] } }), { posts: [] });
  assert.equal(await get({ status: 204, body: null }), undefined);
  await assert.rejects(get(new TypeError("Network request failed")), NoSignal);
  // A guest wifi's own page, whatever its status.
  await assert.rejects(get({ status: 200, body: null }), NoSignal);
  await assert.rejects(get({ status: 403, body: null }), NoSignal);
  await assert.rejects(get({ status: 403, body: { message: "Pay for wifi" } }), NoSignal);
  await assert.rejects(get({ status: 401, body: { error: "not signed in" } }), SignedOut);
});

test("a refusal says why, and a broken server does not read out its insides", async () => {
  const words = (reply: Reply | Error) => get(reply).then(() => "", inWords);
  assert.equal(await words({ status: 403, body: { error: "This diary is private." } }), "This diary is private.");
  assert.equal(await words({ status: 500, body: { error: "relation does not exist" } }), "Something went wrong at Verso. Try again in a minute.");
  assert.match(await words(new Error("offline")), /^No signal\./);
  await assert.rejects(get({ status: 429, body: { error: "Too many" } }), (error) => error instanceof Refused && error.status === 429);
});

test("a second page never repeats what the first showed", () => {
  assert.deepEqual(joined([{ id: 3 }, { id: 2 }], [{ id: 2 }, { id: 1 }]), [{ id: 3 }, { id: 2 }, { id: 1 }]);
});

test("an alert opens only pages the app has", () => {
  for (const path of ["/work/the-dance", "/artist/edgar-degas", "/sighting/12", "/u/priya", "/u/priya/list/quiet-rooms"]) {
    assert.equal(screenFor(path), path);
  }
  for (const path of [null, "/internal/moderation", "https://elsewhere.example/work/x", "//elsewhere.example", "/work/../me", "/patron"]) {
    assert.equal(screenFor(path), null);
  }
});

test("deleting the account empties its diary here and leaves another member's", async () => {
  const store = await newStore();
  await store.log({ key: "mine", userId: ME, work: work(1), venue: MET });
  await store.addPhoto("mine", "mine.jpg");
  await store.log({ key: "theirs", userId: ME + 1, work: work(1), venue: MET });
  assert.deepEqual(await store.forgetMember(ME), ["mine.jpg"]);
  assert.equal((await store.diary(ME)).length, 0);
  assert.equal((await store.diary(ME + 1)).length, 1);
});

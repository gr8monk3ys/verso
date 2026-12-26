import assert from "node:assert/strict";
import test from "node:test";
import { clashes, waiting, type Store } from "../src/core/store.ts";
import { keepForLater, sync } from "../src/core/sync.ts";
import { lost, ME, MET, newStore, Server, work } from "./helpers.ts";

const log = (store: Store, key: string, id = 1) => store.log({ key, userId: ME, work: work(id), venue: MET });
const setup = async () => ({ store: await newStore(), server: new Server() });

/** Logged and synced, then changed on both sides. */
async function synced() {
  const { store, server } = await setup();
  await log(store, "a");
  assert.equal(await sync(store, server, ME), "done");
  return { store, server, row: server.rows[0]! };
}

test("what was logged with no signal goes once, in order", async () => {
  const { store, server } = await setup();
  server.before = lost;
  for (const [i, key] of ["a", "b", "c"].entries()) await log(store, key, i + 1);
  assert.equal(await sync(store, server, ME), "no-signal");
  assert.equal(await store.waitingCount(ME), 3);
  server.before = () => undefined;
  assert.equal(await sync(store, server, ME), "done");
  assert.equal(await sync(store, server, ME, { pull: true }), "done");
  assert.deepEqual(server.rows.map((row) => row.clientUuid), ["a", "b", "c"]);
  assert.equal((await store.diary(ME)).length, 3);
  assert.equal(await store.unsyncedCount(ME), 0);
});

test("a lost reply does not make a second Sighting", async () => {
  const { store, server } = await setup();
  await log(store, "a");
  server.after = lost;
  assert.equal(await sync(store, server, ME), "no-signal");
  assert.equal(server.rows.length, 1, "it had arrived");
  server.after = () => undefined;
  assert.equal(await sync(store, server, ME, { pull: true }), "done");
  assert.equal(server.rows.length, 1);
  assert.equal((await store.diary(ME)).length, 1);
});

test("signal lost half way keeps what landed and sends the rest", async () => {
  const { store, server } = await setup();
  for (const [i, key] of ["a", "b", "c"].entries()) await log(store, key, i + 1);
  server.before = (_method, _path, json) => (json.clientUuid === "b" ? lost() : undefined);
  assert.equal(await sync(store, server, ME), "no-signal");
  assert.equal(await store.waitingCount(ME), 2);
  server.before = () => undefined;
  await sync(store, server, ME);
  assert.deepEqual(server.rows.map((row) => row.clientUuid), ["a", "b", "c"]);
});

test("a rating given before the first upload goes with it", async () => {
  const { store, server } = await setup();
  await log(store, "a");
  await store.rate("a", 7);
  await sync(store, server, ME);
  assert.equal(server.rows[0]!.rating, 7);
  assert.deepEqual(server.asked, ["POST /sightings"]);
});

test("a rating given while the upload is on its way follows it", async () => {
  const { store, server } = await setup();
  await log(store, "a");
  server.after = async (method) => void (method === "POST" && (await store.rate("a", 8)));
  await sync(store, server, ME);
  assert.equal(server.rows[0]!.rating, 8);
  assert.equal(await store.unsyncedCount(ME), 0);
});

test("a rating changed after a lost reply still arrives", async () => {
  const { store, server } = await setup();
  await log(store, "a");
  await store.rate("a", 4);
  server.after = lost;
  await sync(store, server, ME);
  await store.rate("a", 9);
  server.after = () => undefined;
  await sync(store, server, ME);
  assert.equal(server.rows[0]!.rating, 9);
});

test("web and phone change different fields: both stay", async () => {
  const { store, server, row } = await synced();
  row.review = "From the web.";
  await store.rate("a", 8);
  await sync(store, server, ME, { pull: true });
  assert.deepEqual([row.rating, row.review], [8, "From the web."]);
  const [entry] = await store.diary(ME);
  assert.deepEqual([entry!.rating, entry!.review], [8, "From the web."]);
});

for (const [keep, expected] of [["phone", 9], ["web", 3]] as const) {
  test(`web and phone change the same field: the member keeps the ${keep}'s`, async () => {
    const { store, server, row } = await synced();
    row.rating = 3;
    await store.rate("a", 9);
    await store.review("a", "Written on the train.");
    await sync(store, server, ME);
    await sync(store, server, ME);
    let entry = (await store.entry("a"))!;
    assert.deepEqual(clashes(entry), ["rating"]);
    assert.deepEqual([entry.rating, entry.web_rating, row.rating], [9, 3, 3], "both are still there");
    assert.equal(row.review, "Written on the train.", "the other field did not have to wait");
    assert.equal(waiting(entry), false, "it is the member's turn, not the network's");
    assert.equal(await store.unsyncedCount(ME), 1);

    await store.settle("a", "rating", keep);
    await sync(store, server, ME, { pull: true });
    entry = (await store.entry("a"))!;
    assert.deepEqual([entry.rating, row.rating], [expected, expected]);
    assert.equal(await store.unsyncedCount(ME), 0);
  });
}

test("an edit whose reply was lost does not clash with itself", async () => {
  const { store, server, row } = await synced();
  await store.rate("a", 6);
  server.after = lost;
  await sync(store, server, ME);
  assert.equal(row.rating, 6);
  await store.rate("a", 10);
  server.after = () => undefined;
  await sync(store, server, ME);
  await sync(store, server, ME);
  assert.deepEqual(clashes((await store.entry("a"))!), []);
  assert.equal(row.rating, 10);
});

test("changing a rating while the last one is on its way sends both", async () => {
  const { store, server, row } = await synced();
  await store.rate("a", 6);
  server.after = async (method) => {
    if (method !== "PATCH") return;
    server.after = () => undefined;
    await store.rate("a", 2);
  };
  await sync(store, server, ME);
  assert.deepEqual(clashes((await store.entry("a"))!), []);
  await sync(store, server, ME);
  assert.equal(row.rating, 2);
});

test("going back to the old rating after a lost reply wins over the one that arrived", async () => {
  const { store, server, row } = await synced();
  await store.rate("a", 6);
  server.after = lost;
  await sync(store, server, ME);
  await store.rate("a", null);
  assert.equal(await store.waitingCount(ME), 1);
  server.after = () => undefined;
  await sync(store, server, ME, { pull: true });
  assert.deepEqual([row.rating, (await store.entry("a"))!.rating], [null, null]);
  assert.equal(await store.unsyncedCount(ME), 0);
});

test("a rating can be taken off again", async () => {
  const { store, server, row } = await synced();
  await store.rate("a", 6);
  await sync(store, server, ME);
  await store.rate("a", null);
  await sync(store, server, ME);
  assert.equal(row.rating, null);
});

test("an ended session keeps everything, and it goes after signing in again", async () => {
  const { store, server } = await setup();
  await log(store, "a");
  server.before = () => ({ status: 401, body: { error: "not signed in" } });
  assert.equal(await sync(store, server, ME, { pull: true }), "signed-out");
  assert.equal(await store.waitingCount(ME), 1);
  server.before = () => undefined;
  await sync(store, server, ME);
  assert.equal(server.rows.length, 1);
});

test("signing out and somebody else signing in sends nothing of the first member's", async () => {
  const { store, server } = await setup();
  await log(store, "a");
  server.userId = 8;
  assert.equal(await sync(store, server, 8, { pull: true }), "done");
  assert.equal(server.rows.length, 0);
  server.userId = ME;
  await sync(store, server, ME);
  assert.deepEqual(server.rows.map((row) => row.userId), [ME]);
});

for (const [what, reply] of [
  ["a wifi sign-in page", { status: 200, body: null }],
  ["a wifi sign-in page that refuses", { status: 403, body: null }],
  ["somebody else's JSON", { status: 200, body: { ok: true } }],
] as const) {
  test(`${what} is not taken for an answer`, async () => {
    const { store, server } = await setup();
    await log(store, "a");
    server.before = () => reply;
    assert.equal(await sync(store, server, ME, { pull: true }), "no-signal");
    const [entry] = await store.diary(ME);
    assert.deepEqual([entry!.problem, entry!.server_id], [null, null]);
    assert.equal(await store.waitingCount(ME), 1);
  });
}

test("a server in trouble is asked again, and does not hold up the others", async () => {
  const { store, server } = await setup();
  await log(store, "a");
  await log(store, "b", 2);
  server.before = (_m, _p, json) => (json.clientUuid === "a" ? { status: 500, body: { error: "oops" } } : undefined);
  assert.equal(await sync(store, server, ME), "later");
  assert.deepEqual(server.rows.map((row) => row.clientUuid), ["b"]);
  assert.equal(await store.waitingCount(ME), 1);
});

test("a refused Sighting stays on the phone with the reason, and can be tried again", async () => {
  const { store, server } = await setup();
  await log(store, "a");
  await store.rate("a", 5);
  server.before = () => ({ status: 422, body: { error: "There is no such work." } });
  assert.equal(await sync(store, server, ME), "done");
  assert.equal((await store.entry("a"))!.problem, "There is no such work.");
  assert.deepEqual([await store.waitingCount(ME), await store.unsyncedCount(ME)], [0, 1]);
  server.before = () => undefined;
  await store.rate("a", 6);
  await store.tryAgain("a");
  await sync(store, server, ME);
  assert.equal(server.rows[0]!.rating, 6);
});

test("a photo goes after its Sighting, once", async () => {
  const { store, server } = await setup();
  await log(store, "a");
  await store.addPhoto("a", "a.jpg");
  server.after = (method) => void (method === "PUT" && lost());
  assert.equal(await sync(store, server, ME), "no-signal");
  server.after = () => undefined;
  await sync(store, server, ME, { pull: true });
  assert.equal(server.rows[0]!.photo, "/api/media/a.jpg");
  assert.equal(await store.unsyncedCount(ME), 0);
  assert.deepEqual(server.asked.slice(0, 3), ["POST /sightings", "PUT /sightings/101/photo", "PUT /sightings/101/photo"]);
});

test("a photo the server will not take does not stop the Sighting", async () => {
  const { store, server } = await setup();
  await log(store, "a");
  await store.addPhoto("a", "a.jpg");
  server.before = (method) => (method === "PUT" ? { status: 422, body: { error: "That photo is over 8 MB." } } : undefined);
  assert.equal(await sync(store, server, ME), "done");
  const entry = (await store.entry("a"))!;
  assert.deepEqual([entry.server_id, entry.photo_problem, entry.photo_file], [101, "That photo is over 8 MB.", "a.jpg"]);
});

test("a work typed off the label is sent as one, and takes the catalogue's name back", async () => {
  const { store, server } = await setup();
  await store.log({ key: "a", userId: ME, work: { title: "Lavender Mist", artist: "Pollock" }, venue: null });
  let sent: any;
  server.before = (_m, _p, json) => void (sent = json);
  await sync(store, server, ME);
  assert.deepEqual(sent.missing, { title: "Lavender Mist", artist: "Pollock" });
  assert.equal("workId" in sent, false);
  assert.equal((await store.entry("a"))!.work_id, 900);
});

test("the diary kept on the web comes to the phone, all pages of it", async () => {
  const { store, server } = await setup();
  for (let i = 0; i < 401; i++) server.add({ rating: 1 + (i % 10) });
  assert.equal(await sync(store, server, ME, { pull: true }), "done");
  assert.equal((await store.diary(ME)).length, 401);
  assert.equal(await store.unsyncedCount(ME), 0);
});

test("what was deleted on the web goes from the phone, unless it was changed here", async () => {
  const { store, server } = await setup();
  for (const [i, key] of ["a", "b", "c"].entries()) await log(store, key, i + 1);
  await store.addPhoto("a", "a.jpg");
  await sync(store, server, ME);
  await store.review("b", "Not finished with this one.");
  server.rows = server.rows.filter((row) => row.clientUuid === "c");
  const removed: string[] = [];
  await sync(store, server, ME, { pull: true, removeFile: (file) => removed.push(file) });
  const diary = await store.diary(ME);
  assert.deepEqual(diary.map((entry) => entry.key).sort(), ["b", "c"]);
  assert.match(diary.find((entry) => entry.key === "b")!.problem!, /deleted on the web/);
  assert.deepEqual(removed, ["a.jpg"]);
});

test("a diary read half way deletes nothing", async () => {
  const { store, server } = await setup();
  for (let i = 0; i < 300; i++) server.add();
  await sync(store, server, ME, { pull: true });
  server.before = (_m, path) => (path.includes("offset=200") ? lost() : undefined);
  assert.equal(await sync(store, server, ME, { pull: true }), "no-signal");
  assert.equal((await store.diary(ME)).length, 300);
});

test("a museum's list is replaced only by a whole new one", async () => {
  const { store, server } = await setup();
  const venue = { id: 1, slug: "met", name: "The Met", city: "New York", country: "US", works: 1 };
  const list = { ...work(1), gallery: null, haystack: "work 1" };
  server.before = (_m, path) => ({ status: 200, body: path.startsWith("/venues") ? { venues: [venue] } : { works: [list] } });
  await keepForLater(store, server, 1);
  assert.deepEqual(await store.works(1), [list]);
  server.before = () => ({ status: 200, body: "<html>Welcome to Museum Guest" });
  await assert.rejects(keepForLater(store, server, 1));
  assert.deepEqual(await store.works(1), [list]);
});

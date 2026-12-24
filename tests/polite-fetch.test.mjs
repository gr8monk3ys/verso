import { test } from "node:test";
import assert from "node:assert/strict";
import { politeJson } from "../scripts/lib/polite-fetch.mjs";

const answer = (status, body = {}) => ({ ok: status < 400, status, json: async () => body });

test("a busy server is asked again, and a missing record is null", async () => {
  const statuses = [429, 403, 200];
  const get = politeJson(1000, { backoff: 1, fetcher: async () => answer(statuses.shift(), { n: 1 }) });
  assert.deepEqual(await get("https://museum.example/1"), { n: 1 });
  const missing = politeJson(1000, { fetcher: async () => answer(404) });
  assert.equal(await missing("https://museum.example/2"), null);
});

test("our own mistake is not repeated, and a dead server is given up on", async () => {
  let calls = 0;
  const bad = politeJson(1000, { backoff: 1, fetcher: async () => (calls++, answer(400)) });
  await assert.rejects(bad("https://museum.example/"), /museum\.example answered 400/);
  assert.equal(calls, 1);
  const dead = politeJson(1000, { attempts: 3, backoff: 1, fetcher: async () => { calls++; throw new Error("no route"); } });
  await assert.rejects(dead("https://museum.example/"), /no route/);
  assert.equal(calls, 4);
});

test("requests started together leave one at a time", async () => {
  const started = [];
  const get = politeJson(50, { fetcher: async () => (started.push(Date.now()), answer(200)) });
  await Promise.all([1, 2, 3, 4].map(() => get("https://museum.example/")));
  assert.ok(started[3] - started[0] >= 55, `four requests in ${started[3] - started[0]} ms`);
});

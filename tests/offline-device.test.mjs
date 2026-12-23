import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);

/** public/sw.js with a network that answers everything and a cache that remembers what it was given. */
function worker() {
  const stored = new Map();
  const handlers = {};
  const cacheOf = (name) => ({
    put: async (request) => stored.set(new URL(request.url).pathname, name),
    addAll: async (paths) => paths.forEach((path) => stored.set(path, name)),
    match: async () => undefined,
  });
  const caches = { open: async (name) => cacheOf(name), match: async () => undefined, keys: async () => [], delete: async () => true };
  const self = {
    addEventListener: (name, handler) => (handlers[name] = handler),
    location: { origin: "https://verso.test" },
    skipWaiting: () => {},
    clients: { claim: () => {} },
  };
  const fetch = async () => ({ ok: true, type: "basic", clone: () => ({}) });
  vm.runInNewContext(readFileSync(new URL("public/sw.js", root), "utf8"), { self, caches, fetch, URL, Set, Promise, Response });
  return {
    stored,
    async get(path) {
      let answered = false;
      handlers.fetch({
        request: { method: "GET", mode: "navigate", url: `https://verso.test${path}` },
        respondWith: (response) => (answered = response),
      });
      await answered;
      await new Promise((done) => setTimeout(done, 5));
    },
    async install() {
      let work;
      handlers.install({ waitUntil: (promise) => (work = promise) });
      await work;
    },
  };
}

test("the service worker keeps no answer from the API, the diary export above all", async () => {
  const sw = worker();
  for (const path of ["/api/export?format=json", "/api/media/photo.jpg", "/api/sightings"]) await sw.get(path);
  assert.deepEqual([...sw.stored.keys()], []);
});

test("every page goes in the one cache that is emptied when the account changes", async () => {
  const sw = worker();
  await sw.install();
  for (const path of ["/", "/u/ada/diary", "/me/settings"]) await sw.get(path);
  const pages = [...sw.stored].filter(([path]) => !/\.(svg|webmanifest)$/.test(path));
  assert.ok(pages.length >= 6);
  for (const [path, cache] of pages) assert.equal(cache, "verso-pages", path);
  assert.match(readFileSync(new URL("src/lib/offline/account.ts", root), "utf8"), /PAGES = "verso-pages"/);
});

test("no job on the server puts a secret in its command line, where every user of the machine can read it", () => {
  for (const file of readdirSync(new URL("ops/", root)).filter((name) => name.includes(".service"))) {
    const unit = readFileSync(new URL(`ops/${file}`, root), "utf8");
    for (const line of unit.split("\n").filter((text) => text.startsWith("Exec"))) assert.doesNotMatch(line, /\$/, file);
  }
});

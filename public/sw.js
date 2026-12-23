/*
 * Verso service worker.
 *
 * Scope is deliberately narrow. The sighting queue lives in IndexedDB and is
 * flushed by the app, not by the worker — background sync is a nice-to-have,
 * but a diary entry that only exists inside a service worker's retry loop is
 * an entry you cannot see, and §9.1's promise is that logging works with no
 * signal, not that it works invisibly.
 *
 * What this does:
 *   · keeps the app shell and static assets available offline
 *   · serves the last-seen copy of a page when the network fails
 *   · never keeps an answer from the API
 *
 * Pages are drawn for whoever is signed in, so they live in a cache of their
 * own, which src/lib/offline/account.ts empties when that changes.
 */

const VERSION = "verso-v2";
const PAGES = "verso-pages";
const SHELL = ["/", "/capture", "/search", "/offline"];

async function precache() {
  const cache = await caches.open(VERSION);
  const pages = await caches.open(PAGES);
  await cache.addAll(["/manifest.webmanifest", "/icon.svg"]).catch(() => undefined);
  await pages.addAll(SHELL).catch(() => undefined);
  // The cached /offline page only renders if the scripts and styles that
  // hydrate it are cached too, and a visitor who never opened it has none.
  const html = await (await pages.match("/offline"))?.text();
  const assets = new Set(html?.match(/_next\/static\/[^"'\\ ]+/g));
  await cache.addAll([...assets].map((asset) => `/${asset}`)).catch(() => undefined);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== VERSION && key !== PAGES).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // The API answers with one person's data: the export, their photographs.
  if (url.pathname.startsWith("/api/")) return;

  // Immutable build output: cache first.
  if (url.pathname.startsWith("/_next/static")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((response) => {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
            return response;
          }),
      ),
    );
    return;
  }

  // Everything else: network first, falling back to whatever we last saw.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(PAGES).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          return (await caches.match("/offline")) ?? Response.error();
        }
        return Response.error();
      }),
  );
});

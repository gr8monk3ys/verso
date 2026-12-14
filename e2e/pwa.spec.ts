import type { Locator } from "@playwright/test";
import { expect, signIn, test } from "./helpers";
import { diaryEntries, pickWork, VENUE } from "./offline-support";

test("the manifest makes Verso installable, with working icons and the Log and To rate shortcuts", async ({
  page,
  request,
}) => {
  await page.goto("/sign-in");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", "/manifest.webmanifest");

  const response = await request.get("/manifest.webmanifest");
  expect(response.status()).toBe(200);
  const manifest = await response.json();
  expect(manifest).toMatchObject({
    name: "Verso — log the art you see",
    short_name: "Verso",
    start_url: "/capture",
    scope: "/",
    display: "standalone",
  });

  const sizes = manifest.icons.map((icon: { sizes: string; purpose?: string }) => `${icon.sizes} ${icon.purpose ?? ""}`.trim());
  expect(sizes).toEqual(expect.arrayContaining(["192x192 any", "512x512 any", "512x512 maskable"]));
  for (const icon of manifest.icons as { src: string; type: string }[]) {
    const image = await request.get(icon.src);
    expect(image.status(), icon.src).toBe(200);
    expect(image.headers()["content-type"], icon.src).toContain(icon.type);
  }

  const shortcuts = Object.fromEntries(
    (manifest.shortcuts as { name: string; short_name: string; url: string }[]).map((shortcut) => [
      shortcut.name,
      shortcut.url,
    ]),
  );
  expect(shortcuts).toMatchObject({ "Log a work": "/capture", "To rate": "/me/queue" });
});

test("the service worker registers, takes control of the page and caches the offline page", async ({
  page,
}) => {
  await signIn(page, "fen15");
  await page.evaluate(() => navigator.serviceWorker.ready);

  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL))
    .toMatch(/\/sw\.js$/);
  expect(await page.evaluate(async () => (await caches.match("/offline"))?.status)).toBe(200);
});

test.describe("replaying a sighting", () => {
  const sighting = (workId: number) => ({
    clientUuid: crypto.randomUUID(),
    workId,
    venueId: VENUE.id,
    seenOn: new Date().toISOString().slice(0, 10),
    datePrecision: "day",
    rating: null,
    review: null,
    tags: [],
    source: "capture",
    encounter: "original",
  });

  test("a sighting dated on a day that does not exist is refused and the rest of the batch is kept", async ({
    page,
  }) => {
    await signIn(page, "fen15");
    const work = await pickWork(page.request);
    const impossible = { ...sighting(work.id), seenOn: "2150-02-30" };
    const real = sighting(work.id);

    const response = await page.request.post("/api/sightings", { data: [impossible, real] });

    expect(response.status()).toBe(200);
    const body = (await response.json()) as {
      created: { clientUuid: string }[];
      rejected: { clientUuid: string; error: string }[];
    };
    expect(body.rejected).toEqual([
      { clientUuid: impossible.clientUuid, error: "That date is not in the calendar." },
    ]);
    expect(body.created.map((item) => item.clientUuid)).toEqual([real.clientUuid]);
    // The feeds and the diary cast every stored date; one bad row would break them for everyone.
    await page.goto("/u/fen15/diary");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("syncing the same client UUID twice creates one sighting", async ({ page }) => {
    await signIn(page, "fen15");
    const work = await pickWork(page.request);
    const before = (await diaryEntries(page, "fen15", work.title)).count;
    const payload = sighting(work.id);

    const first = await page.request.post("/api/sightings", { data: payload });
    const replay = await page.request.post("/api/sightings", { data: payload });

    expect(first.status()).toBe(200);
    expect(replay.status()).toBe(200);
    const [created] = (await first.json()).created;
    expect((await replay.json()).created).toEqual([created]);
    const { entries } = await diaryEntries(page, "fen15", work.title);
    await expect(entries).toHaveCount(before + 1);
  });

  test("a replay with a rating adds it, and a later replay without one never erases it", async ({
    page,
  }) => {
    await signIn(page, "fen15");
    const work = await pickWork(page.request);
    const rated = (entries: Locator) =>
      entries.filter({ has: page.getByLabel("4.5 out of 5", { exact: true }) });
    const start = await diaryEntries(page, "fen15", work.title);
    const ratedBefore = await rated(start.entries).count();
    const payload = sighting(work.id);

    await page.request.post("/api/sightings", { data: payload });
    await page.request.post("/api/sightings", { data: { ...payload, rating: 9 } });
    let { entries } = await diaryEntries(page, "fen15", work.title);
    await expect(entries).toHaveCount(start.count + 1);
    await expect(rated(entries)).toHaveCount(ratedBefore + 1);

    await page.request.post("/api/sightings", { data: payload });
    ({ entries } = await diaryEntries(page, "fen15", work.title));
    await expect(entries).toHaveCount(start.count + 1);
    await expect(rated(entries)).toHaveCount(ratedBefore + 1);
  });
});

test("the sync endpoint refuses a request with no session", async ({ request }) => {
  const response = await request.post("/api/sightings", {
    data: { clientUuid: crypto.randomUUID(), workId: 1 },
  });
  expect(response.status()).toBe(401);
});

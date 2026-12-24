import type { Page } from "@playwright/test";
import { expect, signIn, signOut, test } from "./helpers";
import {
  arriveAtVenue,
  diaryEntries,
  logFromSearch,
  pickWork,
  pickWorks,
  queuedOnDevice,
  slowStorage,
  thisVisit,
} from "./offline-support";

test("with no signal a work found in the cached venue list is logged to the device and the app says so", async ({
  page,
  context,
}) => {
  const work = await pickWork(page.request);
  await signIn(page, "emeka14");
  await arriveAtVenue(page);

  await context.setOffline(true);
  await logFromSearch(page, work.title);

  await expect(page.getByText("Offline · 1 saved here, will sync")).toBeVisible();
  await expect(page.getByText("Saved on this device and synced when there's signal.")).toBeVisible();
  expect(await queuedOnDevice(page)).toEqual([work.title]);
});

test("sightings logged with no signal all sync when it returns and each lands in the diary once", async ({
  page,
  context,
}) => {
  const works = await pickWorks(page.request, 3);
  await signIn(page, "emeka14");
  const before: number[] = [];
  for (const work of works) before.push((await diaryEntries(page, "emeka14", work.title)).count);
  await arriveAtVenue(page);

  await context.setOffline(true);
  for (const work of works) await logFromSearch(page, work.title);
  await expect(page.getByText("Offline · 3 saved here, will sync")).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText(/saved here|Syncing/)).toBeHidden();
  expect(await queuedOnDevice(page)).toEqual([]);

  for (const [index, work] of works.entries()) {
    const { entries } = await diaryEntries(page, "emeka14", work.title);
    await expect(entries).toHaveCount(before[index]! + 1);
  }
});

test("reloading the page with no signal keeps what was queued", async ({ page, context }) => {
  const work = await pickWork(page.request);
  await signIn(page, "emeka14");
  const before = (await diaryEntries(page, "emeka14", work.title)).count;
  await arriveAtVenue(page);

  await context.setOffline(true);
  await logFromSearch(page, work.title);
  await page.reload();

  await expect(page.getByText("Offline · 1 saved here, will sync")).toBeVisible();
  expect(await queuedOnDevice(page)).toEqual([work.title]);

  await context.setOffline(false);
  await expect(page.getByText(/saved here|Syncing/)).toBeHidden();
  await expect((await diaryEntries(page, "emeka14", work.title)).entries).toHaveCount(before + 1);
});

test("a sighting the screen says is saved is already on the device, however slow the device", async ({
  page,
  context,
}) => {
  const work = await pickWork(page.request);
  await signIn(page, "emeka14");
  await arriveAtVenue(page);

  await context.setOffline(true);
  await slowStorage(page, 1500);
  await logFromSearch(page, work.title);
  await page.reload();

  expect(await queuedOnDevice(page)).toEqual([work.title]);
});

test("when the device cannot save a sighting the screen says so and does not list it as logged", async ({
  page,
  context,
}) => {
  const work = await pickWork(page.request);
  await signIn(page, "emeka14");
  await arriveAtVenue(page);

  await context.setOffline(true);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    };
  });
  await page.getByPlaceholder("Search this venue").fill(work.title);
  const row = page.getByRole("listitem").filter({ has: page.getByText(work.title, { exact: true }) });
  await row.getByRole("button", { name: "Log" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "could not be saved on this device" })).toBeVisible();
  await expect(thisVisit(page)).toHaveCount(0);
  await page.reload();
  expect(await queuedOnDevice(page)).toEqual([]);
});

test("opening a page that was never visited with no signal shows the offline page, which leads back to logging", async ({
  page,
  context,
}) => {
  await signIn(page, "emeka14");
  await arriveAtVenue(page);

  await context.setOffline(true);
  await page.goto("/popular");
  await expect(page.getByRole("heading", { name: "No signal." })).toBeVisible();

  await page.getByRole("link", { name: "Keep logging" }).click();
  await expect(page.getByPlaceholder("Search this venue")).toBeVisible();
});

test("a sync with no session keeps the queued sightings until the user signs in again", async ({
  page,
  context,
}) => {
  const work = await pickWork(page.request);
  await signIn(page, "emeka14");
  const before = (await diaryEntries(page, "emeka14", work.title)).count;
  await arriveAtVenue(page);

  await context.setOffline(true);
  await logFromSearch(page, work.title);

  await context.clearCookies();
  const rejected = page.waitForResponse(
    (response) => response.url().endsWith("/api/sightings") && response.status() === 401,
  );
  await context.setOffline(false);
  await rejected;

  await expect(page.getByText("Syncing 1 sighting…")).toBeVisible();
  expect(await queuedOnDevice(page)).toEqual([work.title]);

  await signIn(page, "emeka14");
  await expect(page.getByText(/saved here|Syncing/)).toBeHidden();
  await expect((await diaryEntries(page, "emeka14", work.title)).entries).toHaveCount(before + 1);
});

test("a rating given to a sighting while it is still queued goes with it when it syncs", async ({
  page,
  context,
}) => {
  const work = await pickWork(page.request);
  await signIn(page, "emeka14");
  const before = await diaryEntries(page, "emeka14", work.title);
  const ratedBefore = await before.entries.filter({ has: page.getByLabel("4 out of 5", { exact: true }) }).count();
  await arriveAtVenue(page);

  await context.setOffline(true);
  await logFromSearch(page, work.title);
  await page.getByRole("button", { name: "4 stars", exact: true }).click();
  await expect(page.getByText("Offline · 1 saved here, will sync")).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText(/saved here|Syncing/)).toBeHidden();

  const { entries } = await diaryEntries(page, "emeka14", work.title);
  await expect(entries).toHaveCount(before.count + 1);
  await expect(
    entries.filter({ has: page.getByLabel("4 out of 5", { exact: true }) }),
  ).toHaveCount(ratedBefore + 1);
});

/** What the device has kept of pages it showed, by path. */
const pagesOnDevice = (page: Page) =>
  page.evaluate(async () =>
    (await (await caches.open("verso-pages")).keys()).map((request) => new URL(request.url).pathname),
  );

test("signing out takes the pages kept for offline off the device", async ({ page, context }) => {
  await signIn(page, "emeka14");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.goto("/u/emeka14/diary");
  await page.goto("/me/settings");
  await expect.poll(() => pagesOnDevice(page)).toEqual(expect.arrayContaining(["/u/emeka14/diary", "/me/settings"]));

  await signOut(page);
  await expect.poll(() => pagesOnDevice(page)).not.toContain("/me/settings");
  expect(await pagesOnDevice(page)).not.toContain("/u/emeka14/diary");

  await context.setOffline(true);
  await page.goto("/u/emeka14/diary");
  await expect(page.getByRole("heading", { name: "No signal." })).toBeVisible();
  await expect(page.getByText("@emeka14")).toHaveCount(0);
});

test("a sighting one person logged with no signal waits for them when somebody else signs in", async ({
  page,
  context,
}) => {
  const work = await pickWork(page.request);
  await signIn(page, "emeka14");
  const mine = (await diaryEntries(page, "emeka14", work.title)).count;
  await arriveAtVenue(page);
  await context.setOffline(true);
  await logFromSearch(page, work.title);

  await context.clearCookies();
  await context.setOffline(false);
  await signIn(page, "fen15");
  await page.goto("/capture");
  await expect(page.getByText(/saved here|Syncing/)).toBeHidden();
  expect((await diaryEntries(page, "fen15", work.title)).count).toBe(0);
  expect(await queuedOnDevice(page)).toEqual([work.title]);

  await signOut(page);
  await signIn(page, "emeka14");
  await expect.poll(() => queuedOnDevice(page)).toEqual([]);
  await expect((await diaryEntries(page, "emeka14", work.title)).entries).toHaveCount(mine + 1);
});

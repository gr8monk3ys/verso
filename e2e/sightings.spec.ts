import type { Page } from "@playwright/test";
import { expect, signIn, test } from "./helpers";

// Every test here signs in as caro12 and tells its rows apart by a marker in
// the review, so nothing depends on what else is in the diary.
const run = Date.now().toString(36);
const marker = (label: string) => `${label} ${run}`;

const DATES_WORK = "/work/footed-bowl-and-plate";
const DIARY_WORK = "/work/fragmentary-marble-grave-stele";
const TWICE_WORK = "/work/relief-fragment-with-parts-of-heads-of-prisoners";

// A valid 1x1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);
const photo = { name: "wall.png", mimeType: "image/png", buffer: PNG };

type Log = {
  review: string;
  rating?: string;
  seenOn?: string;
  precision?: string;
  tags?: string;
  note?: string;
  isPrivate?: boolean;
  reproduction?: boolean;
};

async function logWork(page: Page, workPath: string, log: Log) {
  await page.goto(workPath);
  await page.getByRole("button", { name: "Log this work" }).click();
  if (log.rating) await page.getByRole("button", { name: log.rating, exact: true }).click();
  if (log.seenOn) await page.getByLabel("When").fill(log.seenOn);
  if (log.precision) await page.getByLabel("How sure of the date").selectOption({ label: log.precision });
  await page.getByLabel("Review", { exact: true }).fill(log.review);
  if (log.tags) await page.getByLabel("Tags").fill(log.tags);
  if (log.note) await page.getByLabel("Private note").fill(log.note);
  if (log.isPrivate) await page.getByLabel("Keep this sighting private").check();
  if (log.reproduction) await page.getByLabel("I saw a reproduction, not the original").check();
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("button", { name: "Log this work" })).toBeVisible();
}

const entry = (page: Page, text: string) => page.locator("article:not(:has(article))").filter({ hasText: text });

async function openPermalink(page: Page, text: string) {
  await entry(page, text).locator('a[href^="/sighting/"]').last().click();
  await expect(page).toHaveURL(/\/sighting\/\d+$/);
}

/** The newest sightings are dated today, so they head the diary. */
async function openFromDiary(page: Page, text: string) {
  await page.goto("/u/caro12/diary");
  await openPermalink(page, text);
  return new URL(page.url()).pathname;
}

test("searching the catalogue finds a work and logging it keeps rating, review, tags, note and date", async ({
  page,
}) => {
  const review = marker("A wall of yellow");
  const note = marker("note to self");
  await signIn(page, "caro12");

  await page.goto("/search");
  await page.getByPlaceholder("Title, artist, medium…").fill("sunflowers gogh");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("link", { name: /Sunflowers/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Sunflowers" })).toBeVisible();

  await logWork(page, page.url(), {
    review,
    rating: "3.5 stars",
    tags: `Close Looking ${run}, Revisit!`,
    note,
  });

  const path = await openFromDiary(page, review);
  await expect(page.getByLabel("3.5 out of 5")).toBeVisible();
  await expect(page.getByText(review)).toBeVisible();
  await expect(page.getByText(note)).toBeVisible();
  await expect(page.getByRole("link", { name: "revisit", exact: true })).toBeVisible();

  await page.getByRole("link", { name: `close-looking-${run}` }).click();
  await expect(page).toHaveURL(new RegExp(`/search\\?tag=close-looking-${run}$`));
  await expect(page.getByRole("link", { name: /Sunflowers/ }).first()).toBeVisible();
  expect(path).toMatch(/^\/sighting\/\d+$/);
});

for (const { name, precision, seenOn, shown } of [
  { name: "a day", precision: "That day", seenOn: "2024-05-17", shown: /saw this 17 May 2024/ },
  { name: "a month", precision: "That month", seenOn: "2018-07-20", shown: /saw this \w+ 2018/ },
  { name: "a year", precision: "That year", seenOn: "2019-01-01", shown: /saw this 2019\b/ },
  { name: "no idea", precision: "No idea — from memory", seenOn: undefined, shown: /saw this undated/ },
]) {
  test(`a sighting dated by ${name} shows the precision it was given`, async ({ page }) => {
    const review = marker(`Dated by ${name}`);
    await signIn(page, "caro12");
    await logWork(page, DATES_WORK, { review, precision, seenOn });
    await expect(entry(page, review)).toBeVisible();
    await openPermalink(page, review);
    await expect(page.getByText(shown)).toBeVisible();
    if (name === "a year") await expect(page.getByText(/Jan/)).toBeHidden();
    if (name === "a month") await expect(page.getByText(/saw this \d/)).toBeHidden();
  });
}

test("a reproduction is logged as a distinct, labelled encounter", async ({ page }) => {
  const review = marker("Saw the poster");
  await signIn(page, "caro12");
  await logWork(page, DIARY_WORK, { review, reproduction: true });

  await page.goto("/u/caro12/diary");
  await expect(entry(page, review).getByText("reproduction", { exact: true })).toBeVisible();
  await openPermalink(page, review);
  await expect(page.getByText("Saw a reproduction, not the original")).toBeVisible();
});

test("a photo attached to a sighting is served back", async ({ page }) => {
  const review = marker("With my own photo");
  await signIn(page, "caro12");
  await logWork(page, DIARY_WORK, { review });
  await openFromDiary(page, review);

  await page.locator('input[type="file"]').setInputFiles(photo);
  await page.getByRole("button", { name: "Attach" }).click();

  const image = page.locator("figure img");
  await expect(image).toBeVisible();
  await expect(page.getByText("Photograph by @caro12")).toBeVisible();
  const served = await page.request.get((await image.getAttribute("src"))!);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/png");
  expect(Buffer.compare(await served.body(), PNG)).toBe(0);
});

test("a private note is only ever shown to its author", async ({ page, browser, baseURL }) => {
  const review = marker("Public words");
  const note = marker("only for me");
  await signIn(page, "caro12");
  await logWork(page, DIARY_WORK, { review, note });
  const path = await openFromDiary(page, review);
  await expect(page.getByText(note)).toBeVisible();

  const stranger = await browser.newContext({ baseURL });
  const signedOut = await stranger.newPage();
  await signedOut.goto(path);
  await expect(signedOut.getByText(review)).toBeVisible();
  await expect(signedOut.getByText(note)).toBeHidden();

  const member = await stranger.newPage();
  await signIn(member, "marcus");
  await member.goto(path);
  await expect(member.getByText(review)).toBeVisible();
  await expect(member.getByText(note)).toBeHidden();
  await stranger.close();
});

test("a private sighting and its photo are visible to nobody but its owner", async ({
  page,
  browser,
  baseURL,
}) => {
  const review = marker("Private sighting");
  await signIn(page, "caro12");
  await logWork(page, DIARY_WORK, { review, isPrivate: true });
  const path = await openFromDiary(page, review);
  await page.locator('input[type="file"]').setInputFiles(photo);
  await page.getByRole("button", { name: "Attach" }).click();
  const source = (await page.locator("figure img").getAttribute("src"))!;
  await expect(page.getByText(review)).toBeVisible();

  await page.goto(`/work/${DIARY_WORK.split("/").pop()}`);
  await expect(page.getByText(review)).toBeHidden();

  const stranger = await browser.newContext({ baseURL });
  const signedOut = await stranger.newPage();
  expect((await signedOut.goto(path))?.status()).toBe(404);
  expect((await signedOut.request.get(source)).status()).toBe(404);

  const member = await stranger.newPage();
  await signIn(member, "marcus");
  expect((await member.goto(path))?.status()).toBe(404);
  expect((await member.request.get(source)).status()).toBe(404);
  await stranger.close();
});

test("editing a sighting changes every field the form offers", async ({ page }) => {
  const review = marker("Before the edit");
  const edited = marker("After the edit");
  const note = marker("edited note");
  await signIn(page, "caro12");
  await logWork(page, DIARY_WORK, {
    review,
    rating: "2 stars",
    tags: `before-${run}`,
    note: marker("first note"),
    reproduction: true,
  });
  await openFromDiary(page, review);
  await expect(page.getByText("Saw a reproduction, not the original")).toBeVisible();
  await page.getByRole("link", { name: "Edit" }).click();

  await page.getByRole("button", { name: "5 stars", exact: true }).click();
  await page.getByLabel("When").fill("2023-08-09");
  await page.getByLabel("How sure of the date").selectOption({ label: "That month" });
  await page.getByLabel("Where").selectOption({ label: "The Met Cloisters" });
  await page.getByLabel("Review", { exact: true }).fill(edited);
  await page.getByLabel("Tags").fill(`after-${run}`);
  await page.getByLabel("Private note").fill(note);
  await page.locator('input[type="file"]').setInputFiles(photo);
  await page.getByLabel("I saw a reproduction, not the original").uncheck();
  await page.getByLabel("Show my review on the work's page").uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();

  await expect(page).toHaveURL(/\/sighting\/\d+$/);
  await expect(page.getByLabel("5 out of 5")).toBeVisible();
  await expect(page.getByText(/saw this \w+ 2023/)).toBeVisible();
  await expect(page.getByRole("link", { name: "The Met Cloisters" })).toBeVisible();
  await expect(page.getByText(edited)).toBeVisible();
  await expect(page.getByText(review)).toBeHidden();
  await expect(page.getByRole("link", { name: `after-${run}` })).toBeVisible();
  await expect(page.getByRole("link", { name: `before-${run}` })).toBeHidden();
  await expect(page.getByText(note)).toBeVisible();
  await expect(page.locator("figure img")).toBeVisible();
  await expect(page.getByText("Saw a reproduction, not the original")).toBeHidden();

  await page.goto(DIARY_WORK);
  await expect(entry(page, edited)).toBeHidden();
});

test("changing the work moves a sighting: its page, the diary and both work pages follow", async ({ page }) => {
  const review = marker("Logged on the wrong work");
  const right = "Fragmentary marble grave stele";
  await signIn(page, "caro12");
  await logWork(page, DATES_WORK, { review, rating: "4 stars", tags: `moved-${run}` });
  await openPermalink(page, review);
  const path = new URL(page.url()).pathname;

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("link", { name: "Not the work you saw? Change it" }).click();
  await page.getByLabel("Find the work").fill(right.toLowerCase());
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("button", { name: `It was ${right}`, exact: true }).click();

  await expect(page).toHaveURL(path);
  await expect(page.getByRole("link", { name: right, exact: true })).toBeVisible();
  await expect(page.getByText(review)).toBeVisible();
  await expect(page.getByLabel("4 out of 5")).toBeVisible();
  await expect(page.getByRole("link", { name: `moved-${run}` })).toBeVisible();

  await page.goto(DIARY_WORK);
  await expect(entry(page, review)).toBeVisible();
  await page.goto(DATES_WORK);
  await expect(entry(page, review)).toBeHidden();
  await page.goto("/u/caro12/diary");
  await expect(entry(page, review)).toContainText(right);
});

test("making a sighting private in an edit hides it from everyone else", async ({
  page,
  request,
}) => {
  const review = marker("Soon private");
  await signIn(page, "caro12");
  await logWork(page, DIARY_WORK, { review });
  const path = await openFromDiary(page, review);
  expect((await request.get(path)).status()).toBe(200);

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Keep this sighting private").check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(review)).toBeVisible();

  expect((await request.get(path)).status()).toBe(404);
});

test("deleting a sighting removes its permalink and its photo", async ({ page, request }) => {
  const review = marker("To be deleted");
  await signIn(page, "caro12");
  await logWork(page, DIARY_WORK, { review });
  const path = await openFromDiary(page, review);
  await page.locator('input[type="file"]').setInputFiles(photo);
  await page.getByRole("button", { name: "Attach" }).click();
  const source = (await page.locator("figure img").getAttribute("src"))!;
  expect((await request.get(source)).status()).toBe(200);

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Delete this sighting" }).click();
  await page.getByRole("button", { name: "Delete it" }).click();

  await expect(page).toHaveURL("/u/caro12/diary");
  await expect(entry(page, review)).toBeHidden();
  expect((await page.request.get(path)).status()).toBe(404);
  expect((await request.get(source)).status()).toBe(404);
});

test("logging the same work twice makes two sightings", async ({ page }) => {
  const first = marker("First time");
  const second = marker("Second time");
  await signIn(page, "caro12");

  await page.goto(TWICE_WORK);
  const seen = page.getByText(/You've seen this \d+×/);
  const before = (await seen.count()) ? Number((await seen.innerText()).match(/\d+/)![0]) : 0;

  await logWork(page, TWICE_WORK, { review: first });
  await logWork(page, TWICE_WORK, { review: second });

  await expect(seen).toHaveText(`You've seen this ${before + 2}×`);
  await openPermalink(page, first);
  const firstPath = new URL(page.url()).pathname;
  await page.goto(TWICE_WORK);
  await openPermalink(page, second);
  expect(new URL(page.url()).pathname).not.toBe(firstPath);
});

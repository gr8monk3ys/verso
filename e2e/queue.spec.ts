import type { Page } from "@playwright/test";
import { expect, logSighting, signIn, test } from "./helpers";

// dev13 owns this file. A sighting with no rating and no review is what the
// capture screen leaves behind, so that is what these tests log.
const run = Date.now().toString(36);
const WORK = "finial-of-a-marble-stele-grave-marker";
const TITLE = "Finial of a marble stele (grave marker)";

const rows = (page: Page) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name: TITLE }) });

test("an unrated sighting waits under To rate and leaves once it is rated", async ({ page }) => {
  await signIn(page, "dev13");
  await logSighting(page, WORK);

  await page.goto("/me/queue");
  await expect(page.getByRole("heading", { name: "To rate" })).toBeVisible();
  const before = await rows(page).count();
  expect(before).toBeGreaterThan(0);

  await rows(page).first().getByRole("button", { name: "4 stars", exact: true }).click();
  await rows(page).first().getByRole("button", { name: "Save" }).click();

  await expect(page).toHaveURL("/me/queue");
  await expect(rows(page)).toHaveCount(before - 1);
});

test("rating from the queue keeps a sighting private and keeps its private note", async ({
  page,
  request,
}) => {
  const note = `kept through rating ${run}`;
  await signIn(page, "dev13");
  await logSighting(page, WORK, { privateNote: note, private: true });

  await page.goto("/me/queue");
  const before = await rows(page).count();
  await rows(page).first().getByRole("button", { name: "3.5 stars", exact: true }).click();
  await rows(page).first().getByRole("button", { name: "Save" }).click();
  await expect(rows(page)).toHaveCount(before - 1);

  await page.goto("/u/dev13/diary");
  await page.locator("article:not(:has(article))").filter({ hasText: TITLE }).first().locator('a[href^="/sighting/"]').last().click();
  await expect(page).toHaveURL(/\/sighting\/\d+$/);
  await expect(page.getByLabel("3.5 out of 5")).toBeVisible();
  await expect(page.getByText(note)).toBeVisible();
  expect((await request.get(page.url())).status()).toBe(404);
});

test("writing a review from the queue takes the sighting off it", async ({ page }) => {
  const review = `slept on it ${run}`;
  await signIn(page, "dev13");
  await logSighting(page, WORK);

  await page.goto("/me/queue");
  const before = await rows(page).count();
  await rows(page).first().getByRole("button", { name: "Add a review" }).click();
  await rows(page).first().getByPlaceholder("What did you think, now you've slept on it?").fill(review);
  await rows(page).first().getByRole("button", { name: "Save" }).click();
  await expect(rows(page)).toHaveCount(before - 1);

  await page.goto("/u/dev13/diary");
  await expect(page.getByText(review)).toBeVisible();
});

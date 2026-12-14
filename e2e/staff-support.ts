import { expect, type Browser, type Page } from "@playwright/test";
import { signIn } from "./helpers";

/** A suffix that differs on every run, so a warm server never shows last run's rows. */
export const stamp = Date.now().toString(36);

export type Log = {
  rating?: string;
  review?: string;
  tags?: string;
  privateNote?: string;
  seenOn?: string;
  precision?: string;
  venue?: string;
  private?: boolean;
};

/** Logs a work from its page the way a visitor does, and returns the sighting's path. */
export async function logSighting(page: Page, slug: string, log: Log): Promise<string> {
  await page.goto(`/work/${slug}`);
  await page.getByRole("button", { name: "Log this work" }).click();
  if (log.rating) await page.getByRole("button", { name: log.rating, exact: true }).click();
  if (log.precision) await page.getByLabel("How sure of the date").selectOption({ label: log.precision });
  if (log.seenOn) await page.getByLabel("When").fill(log.seenOn);
  if (log.venue) await page.getByLabel("Where").selectOption({ label: log.venue });
  if (log.review) await page.getByLabel("Review").fill(log.review);
  if (log.tags) await page.getByLabel("Tags").fill(log.tags);
  if (log.privateNote) await page.getByLabel("Private note").fill(log.privateNote);
  if (log.private) await page.getByLabel("Keep this sighting private").check();
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("button", { name: "Log this work" })).toBeVisible();

  // Public reviews are on the work page we land on; private sightings only show in the diary.
  if (log.private || !log.review) await page.goto(`/u/${await handleOf(page)}/diary`);
  // The work page is itself an <article>, so take the card, not the page around it.
  const card = page.locator("article:not(:has(article))").filter({ hasText: log.review ?? slug }).first();
  const href = await card.locator('a[href^="/sighting/"]').first().getAttribute("href");
  expect(href).toMatch(/^\/sighting\/\d+$/);
  return href!;
}

async function handleOf(page: Page): Promise<string> {
  const link = page.getByRole("link", { name: /^@/ }).first();
  return ((await link.textContent()) ?? "").trim().slice(1);
}

/** A second, independent browser session signed in as `handle`. */
export async function sessionFor(browser: Browser, baseURL: string | undefined, handle: string) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await signIn(page, handle);
  return { context, page };
}

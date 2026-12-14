import { type Browser, type Page, expect } from "@playwright/test";
import { signIn } from "./helpers";

/** Distinguishes this run's rows from earlier runs against a reused database. */
export const RUN = Date.now().toString(36);

/**
 * Pages in contexts of our own are not watched by the shared fixture, so they
 * report page and console errors into `errors`, which the spec asserts empty.
 */
export function watchErrors(page: Page, label: string, errors: string[]) {
  page.on("pageerror", (error) => errors.push(`${label} pageerror on ${page.url()}: ${error.message}`));
  page.on("console", (message) => {
    // The browser logs the failed document load of a 404 page; the specs assert those 404s on purpose.
    const isNotFoundDocument = message.location().url === page.url() && message.text().includes("status of 404");
    if (message.type() === "error" && !isNotFoundDocument) errors.push(`${label} console: ${message.text()}`);
  });
}

export async function openSession(
  browser: Browser,
  baseURL: string | undefined,
  handle: string | null,
  errors: string[],
) {
  const page = await (await browser.newContext({ baseURL })).newPage();
  watchErrors(page, handle ?? "signed-out", errors);
  if (handle) await signIn(page, handle);
  return page;
}

/** Visit a path the viewer must not be able to see. */
export async function expectNotFound(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status()).toBe(404);
}

/**
 * Log a work from its page, the way a person backfilling their diary would.
 * Returns the new sighting's path, read off the newest matching row of the
 * logger's own profile.
 */
export async function logSighting(
  page: Page,
  handle: string,
  work: { slug: string; title: string },
  options: { review?: string; venue?: string } = {},
) {
  await page.goto(`/work/${work.slug}`);
  await page.getByRole("button", { name: "Log this work" }).click();
  if (options.review) await page.getByLabel("Review").fill(options.review);
  if (options.venue) await page.getByLabel("Where").selectOption({ label: options.venue });
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByText(/You've seen this/)).toBeVisible();

  await page.goto(`/u/${handle}`);
  const link = page
    .getByRole("article")
    .filter({ hasText: work.title })
    .first()
    .locator('a[href^="/sighting/"]')
    .first();
  return (await link.getAttribute("href"))!;
}

/** The feed row for one specific sighting, whatever else shares its work. */
export const rowFor = (page: Page, sightingPath: string) =>
  page.getByRole("article").filter({ has: page.locator(`a[href="${sightingPath}"]`) });

/** Put the viewer in the wanted follow state using the profile's own button. */
export const setFollowing = (page: Page, handle: string, wanted: boolean) =>
  setFollowingAt(page, `/u/${handle}`, wanted);

/** The same for anything with a follow button on its page: a person, an artist, a venue, a tag. */
export async function setFollowingAt(page: Page, path: string, wanted: boolean) {
  await page.goto(path);
  const toggle = page.getByRole("button", { name: /^(Follow|Following)$/ });
  const label = wanted ? "Following" : "Follow";
  if ((await toggle.textContent()) !== label) await toggle.click();
  await expect(toggle).toHaveText(label);
}

export const alertsBadge = (page: Page) => page.getByRole("link", { name: /^Alerts\s*\d/ });

import { randomBytes } from "node:crypto";
import { type Page } from "@playwright/test";
import { PHOTO, expect, logSighting, signOut, test } from "./helpers";

/**
 * One member's whole life, for the real site as much as for the suite's own
 * (playwright.live.config.ts, the "Live check" workflow). It leans on nothing
 * but the catalogue, and the two members it makes delete themselves.
 */
const live = Boolean(process.env.VERSO_LIVE_URL);
const run = Date.now().toString(36);
const password = randomBytes(18).toString("base64url");
const work = "wheat-field-with-cypresses-gogh";

async function join(page: Page, handle: string) {
  await page.goto("/sign-up");
  await page.getByLabel("Handle").fill(handle);
  // Resend's own test inbox: it counts as delivered and nobody reads it.
  await page.getByLabel("Email (optional)").fill(`delivered+${handle}@resend.dev`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
}

async function leave(page: Page, handle: string) {
  await page.goto("/me/settings");
  await page.getByLabel("Type your handle to confirm").fill(handle);
  await page.getByLabel("Password").last().fill(password);
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL(/\?deleted=1$/);
}

test("a member joins, logs, reviews, is followed and reported, and leaves nothing behind", async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(240_000);
  const shoot = async (name: string) => {
    if (!live) return;
    await page
      .waitForFunction(() => [...document.images].every((image) => image.complete), null, { timeout: 15_000 })
      .catch(() => {});
    await page.screenshot({ path: `live-evidence/${info.project.name}-${name}.png` });
  };
  const ana = `a${info.project.name[0]}_${run}`;
  const ben = `b${info.project.name[0]}_${run}`;
  const review = `Live check ${ana}: the sky moves.`;

  await page.goto("/");
  // Art hangs on the front page even before anybody has logged any.
  await expect(page.getByRole("list", { name: /^Works / }).getByRole("link").first()).toBeVisible();
  const explicit = page.getByRole("link", { name: /L'Origine du monde|La maja desnuda/ });
  await expect(explicit).toHaveCount(0);
  await shoot("home");
  await page.goto("/search");
  await expect(page.locator('a[href^="/work/"]').first()).toBeVisible();
  await expect(explicit).toHaveCount(0);
  await join(page, ana);
  await expect(explicit).toHaveCount(0);
  await shoot("onboarding");
  // Every page of theirs opens before they have logged a thing.
  for (const path of ["", "/diary", "/lists", "/stats", "/followers", "/following"]) {
    await page.goto(`/u/${ana}${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("That didn't load.")).toHaveCount(0);
  }
  // A heading with nothing under it reads as something that failed to load.
  await page.goto(`/u/${ana}`);
  await expect(page.getByRole("heading", { name: "Recent activity" })).toHaveCount(0);
  await page.goto(`/u/${ana}/stats`);
  await expect(page.getByRole("heading", { name: "Logging by month" })).toHaveCount(0);
  for (const path of ["/", "/me/queue", "/me/watchlist", "/me/export", "/me/import", "/me/settings", "/notifications", "/people", "/popular", "/lists"]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await expect(page.getByText("That didn't load.")).toHaveCount(0);
  }

  const sighting = await logSighting(page, work, { rating: "4.5 stars", review });
  await shoot("work");
  await page.goto(sighting);
  await page.locator('input[type="file"]').setInputFiles(PHOTO);
  await page.getByRole("button", { name: "Attach" }).click();
  const photo = page.locator('figure img[src*="/api/media/"]');
  await expect(photo).toBeVisible();
  const source = (await photo.getAttribute("src"))!;
  await shoot("sighting");
  for (const [name, path] of [["feed", "/"], ["search", "/search?q=monet"], ["popular", "/popular"], ["profile", `/u/${ana}`], ["log", "/capture"]] as const) {
    await page.goto(path);
    await shoot(name);
  }

  const other = await browser.newContext({ baseURL });
  const second = await other.newPage();
  await second.goto(sighting);
  await expect(second.getByText(review)).toBeVisible();
  const seen = await second.request.get(source);
  expect(seen.status()).toBe(200);
  // A shared cache would go on serving the photo after it is deleted, made private or blocked.
  expect(seen.headers()["cache-control"]).toMatch(/^private/);
  await join(second, ben);
  await second.goto(`/u/${ana}`);
  await second.getByRole("button", { name: "Follow", exact: true }).click();
  await expect(second.getByRole("button", { name: "Following" })).toBeVisible();
  await second.goto("/");
  await expect(second.getByText(review)).toBeVisible();
  await second.goto(sighting);
  await second.getByText("Report this review").click();
  await second.getByLabel("Anything else? (optional)").fill("Live check: nothing to do");
  await second.getByRole("button", { name: "Send report" }).click();
  await expect(second.getByText("a person will look at this")).toBeVisible();

  await signOut(page);
  await page.goto("/forgot");
  await page.getByLabel("Handle or email").fill(ana);
  await page.getByRole("button", { name: "Send the link" }).click();
  await expect(page.getByText("If that matches an account, a reset link is on its way.")).toBeVisible();
  await page.goto("/sign-in");
  await page.getByLabel("Handle or email").fill(ana);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);

  await leave(page, ana);
  await leave(second, ben);
  expect((await second.request.get(`/u/${ana}`)).status()).toBe(404);
  expect((await second.request.get(sighting)).status()).toBe(404);
  expect((await second.request.get(source)).status()).toBe(404);
  await other.close();
});

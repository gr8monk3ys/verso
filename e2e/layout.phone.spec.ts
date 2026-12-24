import type { Page } from "@playwright/test";
import { expect, signIn, test } from "./helpers";

const PAGES = [
  ["the home page", "/"],
  ["a work", "/work/woman-combing-her-hair-degas"],
  ["an artist", "/artist/edgar-degas"],
  ["a venue", "/venue/met-fifth-avenue"],
  ["a profile", "/u/priya"],
  ["a diary", "/u/priya/diary"],
  ["a stats page", "/u/priya/stats"],
  ["a Year in Art", "/u/priya/year/2150"],
  ["search results", "/search?q=degas"],
  ["the popular chart", "/popular"],
  ["the exhibitions index", "/exhibitions"],
] as const;

async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test.describe("signed out", () => {
  for (const [name, path] of PAGES) {
    test(`${name} does not scroll sideways`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("main")).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });
  }
});

test.describe("signed in, with the tab bar", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, "jo");
  });

  for (const [name, path] of PAGES) {
    test(`${name} does not scroll sideways and its end clears the tab bar`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("main")).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const tabBar = await page.locator("nav.fixed").boundingBox();
      const end = await page.locator("footer").boundingBox();
      expect(tabBar).not.toBeNull();
      expect(end).not.toBeNull();
      expect(end!.y + end!.height).toBeLessThanOrEqual(tabBar!.y + 1);
    });
  }
});

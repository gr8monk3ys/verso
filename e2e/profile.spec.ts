import { expect, signIn, test } from "./helpers";

// Dates in the demo data move with today's date, so nothing here names one.
const DIARY_DAY = /^\d{1,2} [A-Z][a-z]+ \d{4}\s*\d+ works?$/;

test.describe("a public profile, signed out", () => {
  test("shows who they are, what they have seen and where to go next", async ({ page }) => {
    await page.goto("/u/priya");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Priya Raghunathan");
    await expect(page.getByText(/^@priya · /)).toBeVisible();
    for (const label of ["works", "sightings", "days out", "reviews", "following", "followers"]) {
      await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByRole("heading", { name: "Most seen artists" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
    for (const name of ["Diary", "Lists", "Stats"]) {
      await expect(page.getByRole("main").getByRole("link", { name, exact: true })).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "Follow" })).toBeHidden();
  });

  test("the diary groups sightings by day, newest first, with undated ones apart", async ({ page }) => {
    await page.goto("/u/priya/diary");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Priya Raghunathan\s*· diary/);
    const days = page.getByRole("heading", { level: 2 }).filter({ hasText: DIARY_DAY });
    await expect(days.first()).toBeVisible();

    const headings = await page.getByRole("heading", { level: 2 }).allTextContents();
    const dated = headings.filter((text) => DIARY_DAY.test(text.trim()));
    const times = dated.map((text) => Date.parse(`${text.trim().replace(/\s*\d+ works?$/, "")} UTC`));
    expect(times.every((time) => !Number.isNaN(time))).toBe(true);
    expect(times).toEqual([...times].sort((a, b) => b - a));
    for (const [index, text] of headings.entries()) {
      if (/undated/.test(text)) expect(index).toBe(headings.length - 1);
    }
  });

  test("a diary entry links to its work", async ({ page }) => {
    await page.goto("/u/priya/diary");
    await page.locator("article").first().locator('a[href^="/work/"]').first().click();
    await expect(page).toHaveURL(/\/work\//);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("the stats page counts works, sightings, days out and venues", async ({ page }) => {
    await page.goto("/u/priya/stats");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Priya Raghunathan\s*· stats/);
    for (const label of ["Works", "Sightings", "Days out", "Venues"]) {
      await expect(page.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(page.getByRole("heading", { name: "Logging by month" })).toBeVisible();
    await expect(page.getByText(/^How you rate/)).toBeVisible();
  });

  test("Year in Art for a year with sightings shows the tiles and the month-by-month chart", async ({ page }) => {
    await page.goto("/u/priya");
    const href = await page.getByRole("link", { name: / in art$/ }).first().getAttribute("href");
    const year = href?.match(/\/year\/(\d+)$/)?.[1];
    expect(year).toBeTruthy();

    await page.goto(href!);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(year!);
    for (const label of ["works seen", "sightings", "days out", "venues"]) {
      await expect(page.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(page.getByRole("heading", { name: "Month by month" })).toBeVisible();
    await expect(page.getByText(`Nothing logged in ${year}.`)).toBeHidden();
  });

  test("Year in Art for a year with no sightings says nothing was logged", async ({ page }) => {
    await page.goto("/u/priya/year/2150");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("2150");
    await expect(page.getByText("Nothing logged in 2150.")).toBeVisible();
    await expect(page.getByText("works seen")).toBeHidden();
  });

  // priya's list is seeded and no spec edits it; tom's lists are made and deleted by lists.spec.ts as this runs.
  test("another user's public lists can be opened from their lists page", async ({ page }) => {
    await page.goto("/u/priya/lists");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Priya Raghunathan\s*· lists/);
    await page.locator('main a[href^="/u/priya/list/"]').filter({ hasText: "The ten-minute Met" }).click();
    await expect(page).toHaveURL("/u/priya/list/the-ten-minute-met");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("The ten-minute Met");
    await expect(page.getByRole("link", { name: "@priya" })).toBeVisible();
    await expect(page.getByRole("button", { name: /delete/i })).toBeHidden();
  });
});

test.describe("a public profile, signed in", () => {
  test("another user's profile offers follow, and your own does not", async ({ page }) => {
    await signIn(page, "jo");
    await page.goto("/u/priya");
    await expect(page.getByRole("button", { name: "Follow" })).toBeVisible();
    await expect(page.getByText("Block or report")).toBeVisible();

    await page.goto("/u/jo");
    await expect(page.getByRole("button", { name: "Follow" })).toBeHidden();
  });
});

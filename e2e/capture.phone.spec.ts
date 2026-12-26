import type { Page } from "@playwright/test";
import { expect, signIn, test, THIS_MACHINE_ONLY } from "./helpers";

// A fake camera, so the viewfinder path runs. The recogniser in the demo build
// is a venue prior that ignores the pixels, which is what the shortlist shows.
test.use({
  launchOptions: {
    args: [THIS_MACHINE_ONLY, "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
  permissions: ["camera"],
});

const MET = "The Met Fifth Avenue";

const section = (page: Page, heading: string) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: heading }) });
const shortlist = (page: Page) => section(page, "On the wall here");
const thisVisit = (page: Page) => section(page, "This visit");

/** The sync request the offline queue makes once a sighting is logged. */
const nextSync = (page: Page) =>
  page.waitForResponse(
    (response) => response.url().endsWith("/api/sightings") && response.request().method() === "POST",
  );

async function createdId(sync: ReturnType<typeof nextSync>): Promise<number> {
  const body = (await (await sync).json()) as { created: { id: number }[] };
  return body.created[0]!.id;
}

async function openCapture(page: Page) {
  await signIn(page, "marcus");
  await page.goto("/capture");
  await page.getByLabel("Venue").selectOption({ label: MET });
  await expect(shortlist(page).getByRole("button", { name: "Log" })).toHaveCount(3);
}

test("capture shows what is on the wall at the chosen venue and logs nothing until a tap", async ({
  page,
}) => {
  const syncs: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/sightings")) syncs.push(request.method());
  });

  await openCapture(page);
  await expect(page.locator("video")).toBeVisible();
  await expect(page.getByText("No camera here")).toBeHidden();
  const metWall = await shortlist(page).locator("li").allInnerTexts();

  const venue = page.getByLabel("Venue");
  const other = (await venue.locator("option").allInnerTexts()).find((name) => name !== MET);
  expect(other, "the demo data has a second venue with works on the wall").toBeDefined();
  await venue.selectOption({ label: other! });
  await expect(shortlist(page).locator("li")).not.toHaveText(metWall);

  await page.reload();
  await expect(venue.locator("option:checked")).toHaveText(other!);

  await expect(thisVisit(page)).toBeHidden();
  expect(syncs).toEqual([]);
});

test("one tap logs a work and the capture screen stays ready for the next", async ({ page }) => {
  await openCapture(page);

  const firstSync = nextSync(page);
  await shortlist(page).locator("li").first().getByRole("button", { name: "Log" }).click();
  const confirmation = page.getByText("Rate it now, or leave it");
  await expect(confirmation).toBeVisible();
  const firstTitle = await confirmation.locator("strong").innerText();
  const firstId = await createdId(firstSync);

  await expect(page).toHaveURL(/\/capture$/);
  await expect(page.getByText("1 logged today")).toBeVisible();

  const secondSync = nextSync(page);
  await shortlist(page)
    .locator("li")
    .filter({ hasNotText: firstTitle })
    .first()
    .getByRole("button", { name: "Log" })
    .click();
  const secondTitle = await confirmation.locator("strong").innerText();
  const secondId = await createdId(secondSync);

  await expect(page).toHaveURL(/\/capture$/);
  await expect(page.getByText("2 logged today")).toBeVisible();
  await expect(thisVisit(page)).toContainText(firstTitle);
  await expect(thisVisit(page)).toContainText(secondTitle);

  const ratingSync = nextSync(page);
  await page.getByRole("button", { name: "3.5 stars" }).click();
  await ratingSync;
  await expect(thisVisit(page).locator("li").first()).toContainText("3.5 / 5");

  await page.goto(`/sighting/${firstId}`);
  await expect(page.getByRole("link", { name: firstTitle }).first()).toBeVisible();
  await page.goto(`/sighting/${secondId}`);
  await expect(page.getByLabel("3.5 out of 5")).toBeVisible();

  await page.goto("/u/marcus/diary");
  await expect(page.locator(`a[href="/sighting/${firstId}"]`).first()).toBeVisible();
  await expect(page.locator(`a[href="/sighting/${secondId}"]`).first()).toBeVisible();

  await page.goto("/me/queue");
  await expect(page.getByRole("heading", { name: "To rate" })).toBeVisible();
  await expect(page.getByRole("link", { name: firstTitle }).first()).toBeVisible();
});

test.describe("with no service worker between the page and the server", () => {
  // The test holds a search request back, and Playwright cannot hold one the service worker has taken over.
  test.use({ serviceWorkers: "block" });

  test("the search says nothing matches only once a search has come back empty", async ({ page }) => {
    await openCapture(page);
    // Record the message if it ever shows, however briefly.
    await page.evaluate(() => {
      const flags = window as unknown as { saidNothing: boolean };
      flags.saidNothing = false;
      new MutationObserver(() => {
        if (document.body.innerText.includes("Nothing matching here")) flags.saidNothing = true;
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    const saidNothing = () =>
      page.evaluate(() => (window as unknown as { saidNothing: boolean }).saidNothing);
    const box = page.getByPlaceholder("Search this venue — title or artist");

    await box.fill("sunflowers");
    await expect(page.getByRole("listitem").filter({ hasText: "Vincent van Gogh" }).first()).toBeVisible();
    expect(await saidNothing()).toBe(false);

    // A search the server is slow to answer: no verdict until it does.
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(/\/api\/catalogue\?q=/, async (route) => {
      await held;
      await route.continue();
    });
    const asked = page.waitForRequest(/\/api\/catalogue\?q=/);
    await box.fill("zzqq no such work");
    await asked;
    await expect(page.getByRole("listitem").filter({ hasText: "Vincent van Gogh" })).toHaveCount(0);
    expect(await saidNothing()).toBe(false);

    answer();
    await expect(page.getByText("Nothing matching here")).toBeVisible();
  });
});

test("searching instead finds a work in the venue and logs it without leaving capture", async ({
  page,
}) => {
  await openCapture(page);

  await page.getByPlaceholder("Search this venue — title or artist").fill("sunflowers");
  const results = page
    .locator("section")
    .filter({ has: page.getByPlaceholder("Search this venue — title or artist") });
  const row = results.locator("li").filter({ has: page.getByText("Sunflowers", { exact: true }) });
  await expect(row.getByText("Vincent van Gogh")).toBeVisible();

  const sync = nextSync(page);
  await row.getByRole("button", { name: "Log" }).click();
  const id = await createdId(sync);

  await expect(page).toHaveURL(/\/capture$/);
  await expect(page.getByText("Rate it now, or leave it").locator("strong")).toHaveText("Sunflowers");
  await expect(thisVisit(page)).toContainText("Sunflowers");

  await page.goto(`/sighting/${id}`);
  await expect(page.getByRole("link", { name: "Sunflowers" }).first()).toBeVisible();
  await expect(page.getByText("Vincent van Gogh")).toBeVisible();
});

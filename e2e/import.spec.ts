import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, logSighting, signIn, test } from "./helpers";
import { sessionFor, stamp } from "./staff-support";

// kit20 and lena21 are this file's own demo users: lena's diary moves into kit's.
const review = `Moved with the diary ${stamp}`;
const privateNote = `came along too ${stamp}`;

type ExportFile = { format: string; sightings: { review: string | null }[] };

async function downloadExport(page: Page): Promise<string> {
  await page.goto("/me/export");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Download JSON" }).click(),
  ]);
  return readFileSync((await file.path())!, "utf8");
}

async function importFile(page: Page, name: string, contents: string) {
  await page.goto("/me/import");
  await page
    .getByLabel("Verso JSON export")
    .setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(contents) });
  await page.getByRole("button", { name: "Import" }).click();
  return page.getByRole("status");
}

test.describe.configure({ mode: "serial" });

test("the import page sends a signed-out visitor to sign in", async ({ page }) => {
  await page.goto("/me/import");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("a diary exported from one account arrives in another with its review, rating and private note, and a second import adds nothing", async ({
  browser,
  baseURL,
}) => {
  const lena = await sessionFor(browser, baseURL, "lena21");
  await logSighting(lena.page, "repose-alexander", {
    rating: "4 stars",
    review,
    privateNote,
  });
  const exported = await downloadExport(lena.page);
  const total = (JSON.parse(exported) as ExportFile).sightings.length;
  await lena.context.close();

  const kit = await sessionFor(browser, baseURL, "kit20");
  const first = await importFile(kit.page, "verso-lena21.json", exported);
  await expect(first).toContainText(/Added [\d,]+ sightings to your diary\./);
  await expect(first).not.toContainText("left out");

  // Seen today, so it heads the diary's first page.
  await kit.page.goto("/u/kit20/diary");
  const entry = kit.page.locator("article:not(:has(article))").filter({ hasText: review });
  await expect(entry).toHaveCount(1);
  await entry.locator('a[href^="/sighting/"]').first().click();
  await expect(kit.page.getByText(review)).toBeVisible();
  await expect(kit.page.getByText(privateNote)).toBeVisible();
  await expect(kit.page.getByLabel("4 out of 5").first()).toBeVisible();

  const second = await importFile(kit.page, "verso-lena21.json", exported);
  await expect(second).toContainText("Added 0 sightings to your diary.");
  await expect(second).toContainText(`${total.toLocaleString("en-US")} already there`);
  await kit.page.goto("/u/kit20/diary");
  await expect(entry).toHaveCount(1);
  await kit.context.close();
});

test("a member's own export imported into the same diary adds nothing", async ({ page }) => {
  await signIn(page, "kit20");
  const exported = await downloadExport(page);
  const total = (JSON.parse(exported) as ExportFile).sightings.length;
  expect(total).toBeGreaterThan(0);

  const result = await importFile(page, "verso-kit20.json", exported);

  await expect(result).toContainText("Added 0 sightings to your diary.");
  await expect(result).toContainText(`${total.toLocaleString("en-US")} already there`);
});

test("a file that is not a Verso export is refused with a reason and changes nothing", async ({ page }) => {
  await signIn(page, "kit20");
  const before = (JSON.parse(await downloadExport(page)) as ExportFile).sightings.length;

  await expect(await importFile(page, "notes.json", "not json at all")).toContainText("That file is not JSON");
  await expect(await importFile(page, "other.json", JSON.stringify({ format: "letterboxd/1", sightings: [] }))).toContainText(
    "That is not a Verso JSON export",
  );

  expect((JSON.parse(await downloadExport(page)) as ExportFile).sightings.length).toBe(before);
});

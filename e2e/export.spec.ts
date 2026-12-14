import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, logSighting, signIn, test } from "./helpers";
import { sessionFor, stamp } from "./staff-support";

const WORK = "repose-alexander";
const review = `Quiet and warm ${stamp}`;
const privateNote = `only for me ${stamp}`;
const otherNote = `ivo secret ${stamp}`;
const otherReview = `ivo review ${stamp}`;

/** Minimal RFC 4180 reader, enough for the export: quoted cells, doubled quotes, newlines inside quotes. */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (cell += '"', i++);
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") (rows.at(-1)!.push(cell), (cell = ""));
    else if (c === "\n") (rows.at(-1)!.push(cell), rows.push([]), (cell = ""));
    else cell += c;
  }
  rows.at(-1)!.push(cell);
  const [header = [], ...body] = rows;
  return body.map((row) => Object.fromEntries(header.map((name, i) => [name, row[i] ?? ""])));
}

async function download(page: Page, link: string): Promise<string> {
  await page.goto("/me/export");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: link }).click(),
  ]);
  return readFileSync((await file.path())!, "utf8");
}

test.describe.configure({ mode: "serial" });

test("a signed-out request for an export is refused", async ({ request }) => {
  for (const format of ["csv", "json"]) {
    const response = await request.get(`/api/export?format=${format}`);
    expect(response.status()).toBe(401);
    expect(await response.text()).not.toContain("sighting_id");
  }
});

test("the export page sends a signed-out visitor to sign in", async ({ page }) => {
  await page.goto("/me/export");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("the CSV export carries a fresh sighting with its rating, review, tags, private note, date precision and catalogue ids", async ({ page }) => {
  await signIn(page, "ines");
  await logSighting(page, WORK, {
    rating: "4 stars",
    review,
    tags: "portrait, revisit",
    privateNote,
    seenOn: "2025-06-15",
    precision: "That month",
  });

  const rows = parseCsv(await download(page, "Download CSV"));
  const row = rows.find((candidate) => candidate.review === review)!;
  expect(row).toBeTruthy();
  expect(row).toMatchObject({
    title: "Repose",
    artist: "John White Alexander",
    rating_out_of_5: "4",
    private_note: privateNote,
    tags: "portrait revisit",
    date_precision: "month",
    is_private: "0",
    wikidata_qid: "Q20175225",
    accession_number: "1980.224",
    verso_work_slug: WORK,
  });
  expect(row.seen_on).toMatch(/^2025-06/);
  expect(row.met_object_id).toMatch(/^\d+$/);
});

test("the JSON export parses and carries the same sighting plus lists, watchlist and favourites", async ({ page }) => {
  await signIn(page, "ines");
  const data = JSON.parse(await download(page, "Download JSON")) as {
    format: string;
    user: { handle: string };
    counts: { sightings: number };
    sightings: { review: string }[];
    lists: unknown[];
    watchlist: unknown[];
    favourites: unknown[];
  };
  expect(data.format).toBe("verso-export/1");
  expect(data.user.handle).toBe("ines");
  for (const section of [data.lists, data.watchlist, data.favourites]) expect(Array.isArray(section)).toBe(true);
  expect(data.counts.sightings).toBe(data.sightings.length);
  const sighting = data.sightings.find((candidate) => candidate.review === review);
  expect(sighting).toMatchObject({
    rating_out_of_5: 4,
    private_note: privateNote,
    date_precision: "month",
    wikidata_qid: "Q20175225",
    accession_number: "1980.224",
  });
});

test("an export never contains another person's sightings or private notes, in either direction", async ({ browser, baseURL }) => {
  const ivo = await sessionFor(browser, baseURL, "ivo18");
  await logSighting(ivo.page, "tiger-in-repose-barye", {
    review: otherReview,
    privateNote: otherNote,
    private: true,
  });
  const ivoCsv = await download(ivo.page, "Download CSV");
  expect(ivoCsv).toContain(otherNote);
  expect(ivoCsv).not.toContain(privateNote);
  expect(ivoCsv).not.toContain(review);

  const ines = await sessionFor(browser, baseURL, "ines");
  for (const link of ["Download CSV", "Download JSON"]) {
    const text = await download(ines.page, link);
    expect(text).toContain(privateNote);
    expect(text).not.toContain(otherNote);
    expect(text).not.toContain(otherReview);
  }
  await Promise.all([ivo.context.close(), ines.context.close()]);
});

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

async function attachPhoto(page: Page, sightingPath: string): Promise<string> {
  await page.goto(sightingPath);
  await page.locator('input[type="file"]').setInputFiles({ name: "wall.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Attach" }).click();
  const photo = page.locator('img[src^="/api/media/"]');
  await expect(photo).toBeVisible();
  return (await photo.getAttribute("src"))!;
}

test("a photo on a private sighting is served to its owner and to nobody else", async ({ browser, baseURL }) => {
  const ines = await sessionFor(browser, baseURL, "ines");
  const sighting = await logSighting(ines.page, "oedipus-and-the-sphinx-moreau", {
    review: `private photo ${stamp}`,
    private: true,
  });
  const src = await attachPhoto(ines.page, sighting);

  const own = await ines.page.request.get(src);
  expect(own.status()).toBe(200);
  expect(own.headers()["content-type"]).toBe("image/png");
  expect(own.headers()["cache-control"]).toContain("no-store");

  const ivo = await sessionFor(browser, baseURL, "ivo18");
  expect((await ivo.page.request.get(src)).status()).toBe(404);
  const anonymous = await browser.newContext({ baseURL });
  expect((await anonymous.request.get(src)).status()).toBe(404);
  await ivo.page.goto(sighting);
  await expect(ivo.page.getByRole("heading", { name: "Not on this wall." })).toBeVisible();

  await Promise.all([ines.context.close(), ivo.context.close(), anonymous.close()]);
});

test("a photo on a public sighting is public, and deleting the sighting removes it", async ({ browser, baseURL }) => {
  const ines = await sessionFor(browser, baseURL, "ines");
  const sighting = await logSighting(ines.page, "oedipus-and-the-sphinx-moreau", {
    review: `public photo ${stamp}`,
  });
  const src = await attachPhoto(ines.page, sighting);

  const anonymous = await browser.newContext({ baseURL });
  const served = await anonymous.request.get(src);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/png");

  await ines.page.getByRole("button", { name: "Delete" }).click();
  await expect(ines.page).toHaveURL(/\/diary$/);
  expect((await anonymous.request.get(src)).status()).toBe(404);
  expect((await ines.page.request.get(src)).status()).toBe(404);

  await Promise.all([ines.context.close(), anonymous.close()]);
});

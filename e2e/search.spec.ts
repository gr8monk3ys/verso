import type { Page } from "@playwright/test";
import { expect, logSighting, signIn, test } from "./helpers";
import { stamp } from "./staff-support";

// juno19 is this file's own demo user: her name is also a word in five titles.
const JUNO = { handle: "juno19", name: "Juno Gao" };
const WORK = "tiger-in-repose-barye";

async function search(page: Page, query: string) {
  await page.goto("/search");
  await page.getByPlaceholder("Title, artist, medium…").fill(query);
  await page.getByRole("button", { name: "Search" }).click();
}

async function createList(page: Page, title: string, isPublic: boolean) {
  await page.goto(`/u/${JUNO.handle}/lists`);
  await page.getByPlaceholder("Hands, badly painted").fill(title);
  if (!isPublic) await page.getByLabel("Public").uncheck();
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
}

test("one query finds a work, a person, a list and a review, and nothing kept private", async ({ page, browser, baseURL }) => {
  const shown = `Juno in bronze ${stamp}`;
  const hidden = `Juno, unfinished ${stamp}`;
  const review = `Nothing here is Juno, and I looked twice ${stamp}`;
  await signIn(page, JUNO.handle);
  await createList(page, shown, true);
  await createList(page, hidden, false);
  await logSighting(page, WORK, { review });

  const context = await browser.newContext({ baseURL });
  const stranger = await context.newPage();
  await search(stranger, "juno");

  await expect(stranger.getByRole("link", { name: new RegExp(`${JUNO.name}\\s*@${JUNO.handle}`) })).toBeVisible();
  await expect(stranger.getByRole("link", { name: new RegExp(shown) })).toBeVisible();
  await expect(stranger.getByRole("link", { name: /Andiron with figure of Juno/ }).first()).toBeVisible();
  await expect(stranger.getByText(hidden)).toHaveCount(0);

  await stranger.getByRole("link", { name: new RegExp(review) }).click();
  await expect(stranger).toHaveURL(/\/sighting\/\d+$/);
  await expect(stranger.getByText(review)).toBeVisible();
  await context.close();
});

test("a title is found without its accents, and with an article it was catalogued without", async ({ page }) => {
  await search(page, "honore de balzac");
  await expect(page.getByRole("link", { name: /Honoré de Balzac/ }).first()).toBeVisible();

  await search(page, "the woman combing her hair");
  await expect(page.getByRole("link", { name: /Woman Combing Her Hair/ }).first()).toBeVisible();
});

test("a search kept to one venue shows works and no people", async ({ page }) => {
  await page.goto("/search?q=juno&venue=met-fifth-avenue");
  await expect(page.getByText(/(First 60|\d+ works?) for “juno”/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "People" })).toHaveCount(0);

  await page.goto("/search?q=juno");
  await expect(page.getByRole("heading", { name: "People" })).toBeVisible();
});

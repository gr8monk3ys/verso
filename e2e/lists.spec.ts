import { type Page } from "@playwright/test";
import { expect, test } from "./helpers";
import { RUN, alertsBadge, expectNotFound, logSighting, openSession } from "./social-helpers";

const MARBLE = { slug: "marble-akroterion", title: "Marble akroterion" };
const STEPHEN = { slug: "saint-stephen-leinberger", title: "Saint Stephen" };
const FLIGHT = { slug: "flight-into-egypt-tanner", title: "Flight Into Egypt" };
const VISITATION = { slug: "the-visitation-constance", title: "The Visitation" };
const CASSATT = { slug: "young-mother-sewing-cassatt", title: "Young Mother Sewing" };

const errors: string[] = [];
let tom: Page; // owns the lists, the watchlist and the favourites
let hana: Page; // the other person who logs a work tom is watching
let stranger: Page; // signed out

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser, baseURL }) => {
  tom = await openSession(browser, baseURL, "tom", errors);
  hana = await openSession(browser, baseURL, "hana17", errors);
  stranger = await openSession(browser, baseURL, null, errors);
});

test.afterEach(() => {
  expect(errors.splice(0)).toEqual([]);
});

test.afterAll(async () => {
  await Promise.all([tom, hana, stranger].map((page) => page.context().close()));
});

async function createList(page: Page, title: string, options: { ranked?: boolean; isPublic?: boolean }) {
  await page.goto("/u/tom/lists");
  await page.getByPlaceholder("Hands, badly painted").fill(title);
  if (options.ranked) await page.getByLabel("Ranked").check();
  if (options.isPublic === false) await page.getByLabel("Public").uncheck();
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  return new URL(page.url()).pathname;
}

async function addToList(page: Page, work: { slug: string }, listTitle: string) {
  await page.goto(`/work/${work.slug}`);
  await page.getByLabel("List", { exact: true }).selectOption({ label: listTitle });
  await page.getByRole("button", { name: "Add to list" }).click();
  await expect(page.getByRole("link", { name: listTitle, exact: true })).toBeVisible();
}

async function setWatching(page: Page, work: { slug: string }, wanted: boolean) {
  await page.goto(`/work/${work.slug}`);
  const toggle = page.getByRole("button", { name: /^(Want to see|✓ On your watchlist)$/ });
  const label = wanted ? "✓ On your watchlist" : "Want to see";
  if ((await toggle.textContent()) !== label) await toggle.click();
  await expect(toggle).toHaveText(label);
}

test.describe("lists", () => {
  const title = `Cautionary hands ${RUN}`;
  let listPath: string;

  test("a ranked public list takes works added from their pages, in order", async () => {
    listPath = await createList(tom, title, { ranked: true });
    for (const work of [MARBLE, STEPHEN, FLIGHT]) await addToList(tom, work, title);

    await tom.goto(listPath);
    await expect(tom.locator("ol > li")).toHaveText([/Marble akroterion/, /Saint Stephen/, /Flight Into Egypt/]);
  });

  test("a list can be reordered and have an item removed", async () => {
    await tom.goto(listPath);
    await tom.getByRole("button", { name: "Move Flight Into Egypt up" }).click();
    await expect(tom.locator("ol > li")).toHaveText([/Marble akroterion/, /Flight Into Egypt/, /Saint Stephen/]);

    await tom.locator("ol > li").filter({ hasText: "Saint Stephen" }).getByRole("button", { name: "Remove" }).click();
    await expect(tom.locator("ol > li")).toHaveText([/Marble akroterion/, /Flight Into Egypt/]);
  });

  test("a public list is readable and listed when signed out", async () => {
    await stranger.goto(listPath);
    await expect(stranger.getByRole("heading", { name: title })).toBeVisible();
    await expect(stranger.locator("ol > li")).toHaveText([/Marble akroterion/, /Flight Into Egypt/]);

    await stranger.goto("/lists");
    await expect(stranger.getByRole("link", { name: title, exact: true })).toBeVisible();
  });

  test("a private list is visible to its owner and not found when signed out", async () => {
    const privateTitle = `Private shortlist ${RUN}`;
    const privatePath = await createList(tom, privateTitle, { isPublic: false });
    await expect(tom.getByText(/· private/)).toBeVisible();

    await expectNotFound(stranger, privatePath);
    await stranger.goto("/u/tom/lists");
    await expect(stranger.getByRole("link", { name: privateTitle })).toHaveCount(0);

    await tom.goto(privatePath);
    await tom.getByRole("button", { name: "Delete this list" }).click();
  });

  test("deleting a list removes it for everyone", async () => {
    await tom.goto(listPath);
    await tom.getByRole("button", { name: "Delete this list" }).click();
    await expect(tom).toHaveURL("/u/tom/lists");
    await expect(tom.getByRole("link", { name: title })).toHaveCount(0);

    await expectNotFound(stranger, listPath);
  });
});

test.describe("watchlist", () => {
  test("a work added from its page shows under want to see, and leaves when removed", async () => {
    await setWatching(tom, VISITATION, true);
    await tom.goto("/me/watchlist");
    await expect(tom.getByRole("link", { name: VISITATION.title })).toBeVisible();

    await setWatching(tom, VISITATION, false);
    await tom.goto("/me/watchlist");
    await expect(tom.getByRole("link", { name: VISITATION.title })).toHaveCount(0);
  });

  // The alert fires once per work and venue, so each run picks a work the
  // Cloisters does not show yet; RUN spreads runs across the catalogue.
  test("a watcher is told when someone logs the work at a venue that did not show it", async () => {
    type Listed = { slug: string; title: string; haystack: string };
    const onView = async (venue: string) =>
      ((await (await tom.request.get(`/api/catalogue?venue=${venue}&full`)).json()) as { works: Listed[] }).works;
    const shownAtCloisters = new Set((await onView("met-cloisters")).map((work) => work.slug));
    const candidates = (await onView("met-fifth-avenue")).filter(
      (work) => !shownAtCloisters.has(work.slug) && work.haystack.startsWith(work.title.toLowerCase()),
    );
    const work = candidates[parseInt(RUN, 36) % candidates.length]!;

    await setWatching(tom, work, true);
    await logSighting(hana, "hana17", work, { venue: "The Met Cloisters" });

    await tom.goto("/");
    await expect(alertsBadge(tom)).toBeVisible();
    await tom.getByRole("link", { name: /^Alerts/ }).click();
    await expect(tom.getByRole("link", { name: `${work.title} is on display at The Met Cloisters.` })).toBeVisible();

    await setWatching(tom, work, false);
  });
});

test.describe("favourites", () => {
  test("a logged work can be added to and removed from the profile's favourites", async () => {
    await logSighting(tom, "tom", CASSATT);

    // Four slots: free one if the demo profile already fills them.
    const remove = tom.getByRole("button", { name: /^Remove .* from favourites$/ });
    await tom.goto("/u/tom");
    if ((await remove.count()) >= 4) await remove.first().click();
    await expect(remove).not.toHaveCount(4);

    await tom.goto(`/work/${CASSATT.slug}`);
    await tom.getByRole("button", { name: "☆ Favourite" }).click();
    await expect(tom.getByRole("button", { name: "★ A favourite" })).toBeVisible();

    await tom.goto("/u/tom");
    const mine = tom.getByRole("button", { name: `Remove ${CASSATT.title} from favourites` });
    await expect(mine).toBeVisible();
    await mine.click();
    await expect(mine).toHaveCount(0);
  });
});

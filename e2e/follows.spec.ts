import { type Page } from "@playwright/test";
import { expect, logSighting, test } from "./helpers";
import { RUN, openSession, rowFor, setFollowing, setFollowingAt } from "./social-helpers";

// mo22 follows things and reads the feed; nils23 is the stranger who logs.
const errors: string[] = [];
let mo: Page;
let nils: Page;

const TAG = `follows-${RUN}`;
const CLOISTERS = { slug: "met-cloisters", name: "The Met Cloisters" };
type Listed = { slug: string; title: string; artist: string; haystack: string };
/** Works a venue shows whose title is displayed as stored, so a diary row can be found by it. */
async function onView(venue: string): Promise<Listed[]> {
  const { works } = (await (await mo.request.get(`/api/catalogue?venue=${venue}&full`)).json()) as {
    works: Listed[];
  };
  return works.filter((work) => work.haystack.startsWith(work.title.toLowerCase()));
}
/** A different work each run, so a reused database does not pile sightings on one. */
const pick = (works: Listed[], step: number) => works[(parseInt(RUN, 36) + step * 101) % works.length]!;

const reviewsOnly = "/?reviews=1";
const narrow = (page: Page) => page.getByRole("navigation", { name: "Narrow the feed" });

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser, baseURL }) => {
  [mo, nils] = (await Promise.all(
    ["mo22", "nils23"].map((handle) => openSession(browser, baseURL, handle, errors)),
  )) as [Page, Page];
  await setFollowing(mo, "nils23", false);
});

test.afterEach(() => {
  expect(errors.splice(0)).toEqual([]);
});

test.afterAll(async () => {
  await Promise.all([mo, nils].map((page) => page.context().close()));
});

let atTheMet: string; // nils23, reviewed and tagged, at the Met Fifth Avenue

test("following an artist brings a stranger's sighting of their work into the feed", async () => {
  const work = pick(
    (await onView("met-fifth-avenue")).filter((item) => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(item.artist)),
    0,
  );
  await mo.goto(`/work/${work.slug}`);
  const artistPath = (await mo.locator('a[href^="/artist/"]').first().getAttribute("href"))!;
  await setFollowingAt(mo, artistPath, false);
  // The museum's credit on the work can differ: Francisco Goya's own page is
  // "Goya (Francisco de Goya y Lucientes)".
  const artist = await mo.getByRole("heading", { level: 1 }).innerText();

  atTheMet = await logSighting(nils, work.slug, {
    review: `Seen for its maker ${RUN}.`,
    tags: TAG,
    venue: "The Met Fifth Avenue",
  });
  await mo.goto(reviewsOnly);
  await expect(rowFor(mo, atTheMet)).toHaveCount(0);

  await setFollowingAt(mo, artistPath, true);
  await mo.goto(reviewsOnly);
  await expect(rowFor(mo, atTheMet)).toContainText("@nils23");

  await mo.goto("/u/mo22/following");
  const followed = mo.getByRole("listitem").filter({ has: mo.locator(`a[href="${artistPath}"]`) });
  await expect(followed).toContainText(artist);

  await setFollowingAt(mo, artistPath, false);
  await mo.goto(reviewsOnly);
  await expect(rowFor(mo, atTheMet)).toHaveCount(0);
});

test("a followed tag and venue fill the feed, and reviews only and the venue narrow it", async () => {
  const shown = await onView(CLOISTERS.slug);
  const [reviewedWork, bareWork] = [pick(shown, 1), pick(shown, 2)];
  const reviewed = await logSighting(nils, reviewedWork.slug, {
    review: `Cold stone, warm glass ${RUN}.`,
    tags: TAG,
    venue: CLOISTERS.name,
  });
  const bare = await logSighting(nils, bareWork.slug, { venue: CLOISTERS.name });

  await setFollowingAt(mo, `/search?tag=${TAG}`, false);
  await setFollowingAt(mo, `/venue/${CLOISTERS.slug}`, false);
  await setFollowingAt(mo, `/search?tag=${TAG}`, true);
  await mo.goto(reviewsOnly);
  await expect(rowFor(mo, atTheMet)).toBeVisible();
  await expect(rowFor(mo, reviewed)).toBeVisible();
  await expect(narrow(mo).getByRole("link", { name: CLOISTERS.name })).toHaveCount(0);

  await setFollowingAt(mo, `/venue/${CLOISTERS.slug}`, true);
  await mo.goto("/");
  await narrow(mo).getByRole("link", { name: CLOISTERS.name }).click();
  await expect(mo).toHaveURL(`/?venue=${CLOISTERS.slug}`);
  await expect(rowFor(mo, reviewed)).toBeVisible();
  await expect(rowFor(mo, bare)).toBeVisible();
  await expect(rowFor(mo, atTheMet)).toHaveCount(0);

  await narrow(mo).getByRole("link", { name: "Reviews only" }).click();
  await expect(mo).toHaveURL(`/?reviews=1&venue=${CLOISTERS.slug}`);
  await expect(rowFor(mo, reviewed)).toBeVisible();
  await expect(rowFor(mo, bare)).toHaveCount(0);

  await narrow(mo).getByRole("link", { name: "Anywhere" }).click();
  await expect(mo).toHaveURL(reviewsOnly);
  await expect(rowFor(mo, atTheMet)).toBeVisible();
  await expect(rowFor(mo, reviewed)).toBeVisible();
  await expect(rowFor(mo, bare)).toHaveCount(0);

  // Each thing followed is its own way in: the tag gone, the venue still brings its sighting.
  await setFollowingAt(mo, `/search?tag=${TAG}`, false);
  await mo.goto(reviewsOnly);
  await expect(rowFor(mo, atTheMet)).toHaveCount(0);
  await expect(rowFor(mo, reviewed)).toBeVisible();

  await setFollowingAt(mo, `/venue/${CLOISTERS.slug}`, false);
  await mo.goto(reviewsOnly);
  await expect(rowFor(mo, reviewed)).toHaveCount(0);
});

test("a narrowed feed with nothing in it says so and offers the way back", async () => {
  await mo.goto("/?venue=no-such-museum");
  await expect(mo.getByText("No sighting in your feed fits what you narrowed it to.")).toBeVisible();
  await mo.getByRole("link", { name: "Show everything" }).click();
  await expect(mo).toHaveURL("/");
});

test("a signed-out visitor is not offered a follow button on an artist, venue or tag", async ({ page }) => {
  const work = pick(
    (await onView("met-fifth-avenue")).filter((item) => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(item.artist)),
    0,
  );
  await page.goto(`/work/${work.slug}`);
  await page.locator('a[href^="/artist/"]').first().click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Follow/ })).toHaveCount(0);

  for (const path of [`/venue/${CLOISTERS.slug}`, `/search?tag=${TAG}`]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Search" }).or(page.getByRole("heading", { level: 1 })).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^Follow/ })).toHaveCount(0);
  }
});

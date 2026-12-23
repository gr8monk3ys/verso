import { type Page } from "@playwright/test";
import { expect, logSighting, test } from "./helpers";
import { RUN, alertsBadge, expectNotFound, openSession, rowFor, setFollowing } from "./social-helpers";

// Works nobody else's spec logs, picked from the committed catalogue.
const STEPHEN = { slug: "saint-stephen-leinberger", title: "Saint Stephen" };
const VISITATION = { slug: "the-visitation-constance", title: "The Visitation" };
const PLEIADES = { slug: "the-pleiades-vedder", title: "The Pleiades" };
const FLIGHT = { slug: "flight-into-egypt-tanner", title: "Flight Into Egypt" };
const CENTRAL_PARK = { slug: "central-park-prendergast", title: "Central Park" };

const errors: string[] = [];
const person = (page: Page, handle: string) =>
  page.getByRole("listitem").filter({ hasText: `@${handle}` });
let greta: Page; // follows, blocks, reports
let hana: Page; // posts bare logs, receives likes and comments
let tom: Page; // posts reviews, likes, comments
let elena: Page; // the person who gets blocked

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser, baseURL }) => {
  const pages = await Promise.all(
    ["greta16", "hana17", "tom", "elena"].map((handle) => openSession(browser, baseURL, handle, errors)),
  );
  [greta, hana, tom, elena] = pages as [Page, Page, Page, Page];
});

test.afterEach(() => {
  expect(errors.splice(0)).toEqual([]);
});

test.afterAll(async () => {
  await Promise.all([greta, hana, tom, elena].map((page) => page.context().close()));
});

let stephenPath: string; // hana17, a bare log
let visitationPath: string; // tom, a reviewed sighting
let pleiadesPath: string; // hana17, a bare log posted after tom's review

test("following someone puts their next sighting in your feed and on the follow lists", async () => {
  await setFollowing(greta, "hana17", false);
  await setFollowing(greta, "hana17", true);

  stephenPath = await logSighting(hana, STEPHEN.slug);

  await greta.goto("/");
  await expect(rowFor(greta, stephenPath)).toContainText("@hana17");

  await greta.goto("/u/hana17/followers");
  await expect(person(greta, "greta16")).toBeVisible();
  await greta.goto("/u/greta16/following");
  await expect(person(greta, "hana17")).toBeVisible();
});

test("the feed floats a review above a bare log posted after it", async () => {
  await setFollowing(greta, "tom", true);

  visitationPath = await logSighting(tom, VISITATION.slug, {
    review: `Better in winter light ${RUN}.`,
  });
  pleiadesPath = await logSighting(hana, PLEIADES.slug);

  await greta.goto("/");
  await expect(rowFor(greta, visitationPath)).toContainText(`Better in winter light ${RUN}.`);
  await expect(rowFor(greta, pleiadesPath)).toBeVisible();
  const rows = await greta.getByRole("article").evaluateAll(
    (articles, paths) =>
      paths.map((path) => articles.findIndex((article) => article.querySelector(`a[href="${path}"]`))),
    [visitationPath, pleiadesPath],
  );
  expect(rows[0]).toBeGreaterThanOrEqual(0);
  expect(rows[0]).toBeLessThan(rows[1]!);
});

test("unfollowing removes their sightings from your feed", async () => {
  await setFollowing(greta, "hana17", false);

  await greta.goto("/");
  await expect(rowFor(greta, visitationPath)).toBeVisible();
  await expect(rowFor(greta, stephenPath)).toHaveCount(0);
  await expect(rowFor(greta, pleiadesPath)).toHaveCount(0);

  await greta.goto("/u/hana17/followers");
  await expect(person(greta, "greta16")).toHaveCount(0);
});

test("liking a sighting notifies its owner, and unliking takes the like back", async () => {
  await tom.goto(pleiadesPath);
  await tom.getByRole("button", { name: "♥ 0" }).click();
  await expect(tom.getByRole("button", { name: "♥ 1" })).toBeVisible();
  await tom.getByRole("button", { name: "♥ 1" }).click();
  await expect(tom.getByRole("button", { name: "♥ 0" })).toBeVisible();

  await hana.goto("/");
  await expect(alertsBadge(hana)).toBeVisible();
  await hana.getByRole("link", { name: /^Alerts/ }).click();
  await expect(hana.getByRole("link", { name: "@tom liked your review of The Pleiades." }).first()).toBeVisible();

  await hana.goto("/");
  await expect(hana.getByRole("link", { name: "Alerts", exact: true })).toBeVisible();
});

test("commenting on a sighting shows the comment and notifies its owner", async () => {
  const comment = `The hands are doing all the work ${RUN}.`;
  await tom.goto(pleiadesPath);
  await tom.getByPlaceholder("Say something").fill(comment);
  await tom.getByRole("button", { name: "Post" }).click();
  await expect(tom.getByText(comment)).toBeVisible();

  await hana.goto("/");
  await expect(alertsBadge(hana)).toBeVisible();
  await hana.getByRole("link", { name: /^Alerts/ }).click();
  await expect(hana.getByRole("link", { name: "@tom commented on your review." }).first()).toBeVisible();
});

test("reporting a sighting shows a confirmation", async () => {
  await greta.goto(pleiadesPath);
  await greta.getByText("Report this review").click();
  await greta.getByRole("combobox").selectOption({ label: "Spam or advertising" });
  await greta.getByRole("button", { name: "Send report" }).click();
  await expect(greta.getByText("Thanks — a person will look at this.")).toBeVisible();
});

test("reporting an account shows a confirmation", async () => {
  await greta.goto("/u/elena");
  await greta.getByText("Block or report").click();
  await greta.getByRole("button", { name: "Report this account" }).click();
  await expect(greta.getByText("Thanks — a person will look at this.")).toBeVisible();
});

test("a missing work goes straight into the diary, after works it may already be", async () => {
  await greta.goto("/capture/report?title=Woman+Combing+Her+Hair&artist=Edgar+Degas");
  await greta.getByRole("button", { name: "Add it and log it" }).click();
  await expect(greta.getByRole("heading", { name: "Is it one of these?" })).toBeVisible();
  await expect(greta.locator('a[href="/work/woman-combing-her-hair-degas"]')).toBeVisible();

  const title = `Unlisted bronze ${RUN}`;
  await greta.getByLabel("Title").fill(title);
  await greta.getByRole("button", { name: "None of these, add it" }).click();
  await expect(greta).toHaveURL(/\/sighting\/\d+$/);
  await expect(greta.getByText("Only you can see this for now.")).toBeVisible();
  await greta.goto("/u/greta16/diary");
  await expect(greta.getByRole("link", { name: title })).toBeVisible();
});

test("the people page offers someone to follow, and following them sticks", async () => {
  await greta.goto("/people");
  const row = greta.getByRole("listitem").filter({ has: greta.getByRole("button", { name: "Follow", exact: true }) }).first();
  const handle = (await row.getByRole("link").first().textContent())!.match(/@(\w+)/)![1]!;
  await row.getByRole("button", { name: "Follow", exact: true }).click();
  await expect(greta.getByRole("listitem").filter({ hasText: `@${handle}` }).first().getByRole("button", { name: "Following" })).toBeVisible();

  await greta.goto("/u/greta16/following");
  await expect(person(greta, handle)).toBeVisible();
  await setFollowing(greta, handle, false);
});

test.describe("blocking", () => {
  let elenaPath: string;
  let gretaPath: string;
  const elenaComment = `Hung too high ${RUN}.`;

  test("blocking hides the blocked person's sightings and comments from the blocker", async () => {
    await greta.goto("/u/elena");
    await greta.getByText("Block or report").click();
    const unblock = greta.getByRole("button", { name: "Unblock @elena" });
    if (await unblock.isVisible()) await unblock.click();
    await expect(greta.getByRole("button", { name: "Block @elena", exact: true })).toBeVisible();

    await setFollowing(greta, "elena", true);
    elenaPath = await logSighting(elena, FLIGHT.slug, { review: `Smaller than I expected ${RUN}.` });
    await elena.goto(pleiadesPath);
    await elena.getByPlaceholder("Say something").fill(elenaComment);
    await elena.getByRole("button", { name: "Post" }).click();
    await expect(elena.getByText(elenaComment)).toBeVisible();

    await greta.goto("/");
    await expect(rowFor(greta, elenaPath)).toBeVisible();
    await greta.goto(pleiadesPath);
    await expect(greta.getByText(elenaComment)).toBeVisible();

    await greta.goto("/u/elena");
    await greta.getByText("Block or report").click();
    await greta.getByRole("button", { name: "Block @elena", exact: true }).click();
    await expect(greta.getByRole("button", { name: "Unblock @elena" })).toBeVisible();

    await greta.goto("/");
    await expect(rowFor(greta, elenaPath)).toHaveCount(0);
    await greta.goto("/u/greta16/following");
    await expect(person(greta, "elena")).toHaveCount(0);
    await expectNotFound(greta, elenaPath);
    await greta.goto(pleiadesPath);
    await expect(greta.getByText(elenaComment)).toHaveCount(0);
  });

  test("a blocked person cannot reach the person who blocked them", async () => {
    gretaPath = await logSighting(greta, CENTRAL_PARK.slug, { review: `Kept thinking about this ${RUN}.` });

    await expectNotFound(elena, gretaPath);
    await expect(elena).toHaveTitle(/Not found/);

    for (const path of [`/work/${CENTRAL_PARK.slug}`, "/u/greta16", "/u/greta16/diary"]) {
      await elena.goto(path);
      await expect(elena.getByText(`Kept thinking about this ${RUN}.`)).toHaveCount(0);
    }

    await elena.goto("/u/greta16");
    const refused = elena.waitForResponse((response) => response.request().method() === "POST");
    await elena.getByRole("button", { name: "Follow", exact: true }).click();
    await refused;
    await greta.goto("/u/greta16/followers");
    await expect(person(greta, "elena")).toHaveCount(0);
  });

  test("unblocking brings the person's sightings back", async () => {
    await greta.goto("/u/elena");
    await greta.getByText("Block or report").click();
    await greta.getByRole("button", { name: "Unblock @elena" }).click();
    await expect(greta.getByRole("button", { name: "Block @elena", exact: true })).toBeVisible();

    await greta.goto(elenaPath);
    await expect(greta.getByText(`Smaller than I expected ${RUN}.`)).toBeVisible();
  });
});

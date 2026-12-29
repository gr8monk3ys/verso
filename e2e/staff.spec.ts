import { expect, logSighting, signIn, test } from "./helpers";
import { setFollowing } from "./social-helpers";
import { sessionFor, stamp } from "./staff-support";

const INTERNAL_PAGES = [
  "/internal",
  "/internal/metrics",
  "/internal/moderation",
  "/internal/reconciliation",
  "/internal/venue/met-fifth-avenue",
];

for (const path of INTERNAL_PAGES) {
  test(`${path} sends a signed-out visitor to sign in and shows nothing internal`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByRole("heading", { name: /Gates|Moderation|Internal|reconciliation|Met Fifth/i })).toHaveCount(0);
  });

  test(`${path} is a 404 for a signed-in user who is not staff`, async ({ browser, baseURL }) => {
    // Its own session: the browser logs the 404 as a console error, which the default page would fail on.
    const { context, page } = await sessionFor(browser, baseURL, "ines");
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Not on this wall." })).toBeVisible();
    await expect(page.getByText(/Gates|Moderation|Q-number|Anonymisation/)).toHaveCount(0);
    await context.close();
  });
}

test("staff see the internal index and can reach each tool from it", async ({ page }) => {
  await signIn(page, "priya");
  await page.goto("/internal");
  await expect(page.getByRole("heading", { name: "Internal" })).toBeVisible();
  await page.getByRole("link", { name: "Gates" }).first().click();
  await expect(page.getByRole("heading", { name: "Gates" })).toBeVisible();
  await page.getByRole("link", { name: "Reconciliation" }).click();
  await expect(page.getByRole("heading", { name: "Catalogue reconciliation" })).toBeVisible();
  await page.goto("/internal");
  await expect(page.getByRole("link", { name: "The Met Fifth Avenue — institutional view" })).toHaveAttribute(
    "href",
    "/internal/venue/met-fifth-avenue",
  );
});

test("the gates page shows V0, V1 and the catalogue guardrail with a state each, and says the data is generated", async ({ page }) => {
  await signIn(page, "priya");
  await page.goto("/internal/metrics");
  for (const title of [/^V0 /, /^V1 /, /^Guardrail /]) {
    const gate = page.locator("section").filter({ has: page.getByText(title) });
    await expect(gate.getByText(/^(PASS|FAIL)$/)).toBeVisible();
    await expect(gate.getByText(/^(pass|fail)$/).first()).toBeVisible();
    await expect(gate.locator("td.tabular-nums").first()).toHaveText(/\d|—/);
  }
  await expect(page.getByText("Catalogue match accuracy")).toBeVisible();
  await expect(page.getByText("GENERATED DATA")).toBeVisible();
});

test("a report is reviewed by staff: hiding removes the review from the work page, the feed and its own page, dismissing leaves it", async ({ browser, baseURL, page }) => {
  const slug = "tiger-in-repose-barye";
  const hidden = `Hide me ${stamp}`;
  const kept = `Keep me ${stamp}`;

  const ines = await sessionFor(browser, baseURL, "ines");
  const ivo = await sessionFor(browser, baseURL, "ivo18");
  const hiddenPath = await logSighting(ines.page, slug, { review: hidden });
  const keptPath = await logSighting(ivo.page, slug, { review: kept });

  await setFollowing(ivo.page, "ines", true);
  await ivo.page.goto("/");
  await expect(ivo.page.getByText(hidden)).toBeVisible();

  for (const [reporter, path] of [[ivo.page, hiddenPath], [ines.page, keptPath]] as const) {
    await reporter.goto(path);
    await reporter.getByText("Report this review").click();
    await reporter.getByRole("button", { name: "Send report" }).click();
    await expect(reporter.getByText("a person will look at this")).toBeVisible();
  }

  // Staff reach the queue from their own profile; nobody else is shown the way.
  await ivo.page.goto("/me");
  await expect(ivo.page.getByRole("link", { name: "Settings" })).toBeVisible();
  await expect(ivo.page.getByRole("link", { name: "Moderation" })).toHaveCount(0);
  await signIn(page, "priya");
  await page.goto("/me");
  await page.getByRole("link", { name: "Moderation" }).click();
  await expect(page.getByRole("heading", { name: "Moderation" })).toBeVisible();
  const hiddenReport = page.getByRole("listitem").filter({ has: page.locator(`a[href="${hiddenPath}"]`) });
  const keptReport = page.getByRole("listitem").filter({ has: page.locator(`a[href="${keptPath}"]`) });
  await expect(hiddenReport).toContainText("by @ines");
  await expect(hiddenReport).toContainText("reported by @ivo18");
  await expect(keptReport).toContainText("by @ivo18");

  await hiddenReport.getByRole("button", { name: "Hide the review" }).click();
  await expect(hiddenReport).toHaveCount(0);
  await keptReport.getByRole("button", { name: "Nothing wrong here" }).click();
  await expect(keptReport).toHaveCount(0);

  const visitor = await browser.newContext({ baseURL });
  const anon = await visitor.newPage();
  await anon.goto(`/work/${slug}`);
  await expect(anon.getByText(kept)).toBeVisible();
  await expect(anon.getByText(hidden)).toHaveCount(0);

  await anon.goto(hiddenPath);
  await expect(anon.locator(`a[href="/work/${slug}"]`).first()).toBeVisible();
  await expect(anon.getByText(hidden)).toHaveCount(0);
  await ivo.page.goto("/");
  await expect(ivo.page.locator(`a[href="${hiddenPath}"]`).first()).toBeVisible();
  await expect(ivo.page.getByText(hidden)).toHaveCount(0);
  await ines.page.goto(hiddenPath);
  await expect(ines.page.getByText(hidden)).toBeVisible();

  await Promise.all([ines.context.close(), ivo.context.close(), visitor.close()]);
});

test("a work a member adds is theirs alone until staff add it, and stays so if they refuse", async ({ browser, baseURL, page }) => {
  const ines = await sessionFor(browser, baseURL, "ines");
  const visitor = await browser.newContext({ baseURL });
  const anon = await visitor.newPage();
  const titles = [`Added work ${stamp}`, `Refused work ${stamp}`];
  const paths: string[] = [];
  for (const title of titles) {
    await ines.page.goto("/capture/report");
    await ines.page.getByLabel("Title").fill(title);
    await ines.page.getByRole("button", { name: "Add it and log it" }).click();
    await expect(ines.page.getByText("Only you can see this for now.")).toBeVisible();
    paths.push((await ines.page.getByRole("link", { name: title }).getAttribute("href"))!);
    expect((await anon.goto(paths.at(-1)!))!.status()).toBe(404);
  }

  await signIn(page, "priya");
  await page.goto("/internal/moderation");
  const added = page.getByRole("listitem").filter({ hasText: titles[0] });
  const refused = page.getByRole("listitem").filter({ hasText: titles[1] });
  await expect(added).toContainText("from @ines");
  await added.getByLabel("Already here, at this address").fill("/work/no-such-work");
  await added.getByRole("button", { name: "It is this one" }).click();
  await expect(added.getByRole("alert")).toHaveText("There is no work at that address.");
  await added.getByLabel("Artist").fill("A Local Sculptor");
  await added.getByRole("button", { name: "Add to catalogue" }).click();
  await expect(added).toHaveCount(0);
  await refused.getByRole("button", { name: "Can't add" }).click();
  await expect(refused).toHaveCount(0);

  await anon.goto(paths[0]!);
  await expect(anon.getByRole("heading", { level: 1 })).toHaveText(titles[0]!);
  await expect(anon.getByText("A Local Sculptor")).toBeVisible();
  expect((await anon.goto(paths[1]!))!.status()).toBe(404);
  await ines.page.goto(paths[1]!);
  await expect(ines.page.getByText("We could not add this work to the catalogue.")).toBeVisible();
  await Promise.all([ines.context.close(), visitor.close()]);
});

test("reconciliation lists the contested Q-numbers and settling one removes it from the queue", async ({ page }) => {
  await signIn(page, "priya");
  await page.goto("/internal/reconciliation");
  const groups = page.getByRole("listitem").filter({ hasText: "claimed by 2 works" });
  await expect(groups.first()).toBeVisible();
  await expect(groups.first().getByRole("link", { name: /^Q\d+$/ })).toBeVisible();
  await expect(groups.first().getByText(/accession/).first()).toBeVisible();

  // Settling consumes a contested group and the last one is left for the next run.
  expect(
    await groups.count(),
    "the contested Q-numbers are used up: reset the e2e database with `npm run e2e:server`",
  ).toBeGreaterThan(1);
  const group = groups.first();
  const qid = (await group.getByRole("link", { name: /^Q\d+$/ }).textContent())!;
  const works = group.locator('a[href^="/work/"]');
  const keeperPath = (await works.nth(0).getAttribute("href"))!;
  const loserPath = (await works.nth(1).getAttribute("href"))!;
  await group.getByRole("button", { name: "This one keeps it" }).first().click();
  await expect(page.getByRole("link", { name: qid, exact: true })).toHaveCount(0);

  await page.goto(keeperPath);
  await expect(page.locator(`a[href$="/wiki/${qid}"]`)).toBeVisible();
  await page.goto(loserPath);
  await expect(page.locator(`a[href$="/wiki/${qid}"]`)).toHaveCount(0);
});

test("merging a contested pair leaves one work with the other's sightings and its old address", async ({ page }) => {
  await signIn(page, "priya");
  await page.goto("/internal/reconciliation");
  const contested = page.getByRole("listitem").filter({ hasText: "claimed by 2 works" }).last();
  const qid = (await contested.getByRole("link", { name: /^Q\d+$/ }).textContent())!;
  const works = contested.locator('a[href^="/work/"]');
  const keptPath = (await works.nth(0).getAttribute("href"))!;
  const mergedPath = (await works.nth(1).getAttribute("href"))!;

  const review = `Logged on the record that goes ${stamp}`;
  await logSighting(page, mergedPath.replace("/work/", ""), { review });

  await page.goto("/internal/reconciliation");
  const group = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: qid, exact: true }) });
  await group.getByText("They are the same object").click();
  await expect(group.getByText("This cannot be undone.")).toBeVisible();
  await group.getByRole("button", { name: /^Merge into / }).first().click();
  await expect(page.getByRole("link", { name: qid, exact: true })).toHaveCount(0);

  await page.goto(mergedPath);
  await expect(page).toHaveURL(keptPath);
  await expect(page.getByText(review)).toBeVisible();
  await expect(page.locator(`a[href$="/wiki/${qid}"]`)).toBeVisible();
});

test("the venue dashboard hides anything fewer than five visitors logged", async ({ browser, baseURL, page }) => {
  const slug = "oedipus-and-the-sphinx-moreau";
  const review = `Two visitors ${stamp}`;
  for (const handle of ["ines", "ivo18"]) {
    const session = await sessionFor(browser, baseURL, handle);
    await logSighting(session.page, slug, { review, venue: "The Met Cloisters" });
    await session.context.close();
  }

  await signIn(page, "priya");
  await page.goto("/internal/venue/met-cloisters");
  await expect(page.getByRole("heading", { name: "The Met Cloisters" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Oedipus and the Sphinx" })).toHaveCount(0);

  const visitorCounts = await page
    .locator("section", { has: page.getByRole("heading", { name: "What people stop at" }) })
    .locator("tbody tr td:nth-child(2)")
    .allTextContents();
  for (const count of visitorCounts) expect(Number(count)).toBeGreaterThanOrEqual(5);
  await expect(page.getByText(review)).toHaveCount(0);
  await expect(page.getByText(/Anonymisation policy/)).toBeVisible();
});

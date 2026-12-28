import { type APIRequestContext, type Page } from "@playwright/test";
import { BACKUP_TOKEN, expect, logSighting, mailTo, test } from "./helpers";
import { RUN, openSession, openSessions } from "./social-helpers";

// orla24 asks for mail and keeps a watchlist; pia25 is the member whose
// sightings and likes give Verso something to tell her.
const ORLA = "orla24@example.test";
const errors: string[] = [];
let orla: Page;
let pia: Page;

test.beforeAll(async ({ browser, baseURL }) => {
  [orla, pia] = (await openSessions(browser, baseURL, ["orla24", "pia25"], errors)) as [Page, Page];
});

test.afterEach(() => {
  expect(errors.splice(0)).toEqual([]);
});

test.afterAll(async () => {
  await Promise.all([orla, pia].map((page) => page.context().close()));
});

type Listed = { slug: string; title: string; haystack: string };
/**
 * Works the Cloisters shows and Fifth Avenue does not yet: logging one at
 * Fifth Avenue is news to its watchers. lists.spec.ts takes the opposite
 * direction, so the two files never race for the same alert.
 */
async function newToFifthAvenue(request: APIRequestContext, count: number): Promise<Listed[]> {
  const onView = async (venue: string) =>
    ((await (await request.get(`/api/catalogue?venue=${venue}&full`)).json()) as { works: Listed[] }).works;
  const there = new Set((await onView("met-fifth-avenue")).map((work) => work.slug));
  const candidates = (await onView("met-cloisters")).filter(
    (work) => !there.has(work.slug) && work.haystack.startsWith(work.title.toLowerCase()),
  );
  const start = parseInt(RUN, 36) % candidates.length;
  return Array.from({ length: count }, (_, step) => candidates[(start + step) % candidates.length]!);
}

async function watch(page: Page, work: Listed) {
  await page.goto(`/work/${work.slug}`);
  const toggle = page.getByRole("button", { name: /^(Want to see|✓ On your watchlist)$/ });
  if ((await toggle.textContent()) !== "✓ On your watchlist") await toggle.click();
  await expect(toggle).toHaveText("✓ On your watchlist");
}

async function chooseMail(page: Page, wanted: { alerts: boolean; digest: boolean }) {
  await page.goto("/me/settings");
  await page.getByLabel("When a work on my watchlist goes on display").setChecked(wanted.alerts);
  await page.getByLabel("A summary of what is new in Alerts").setChecked(wanted.digest);
  const saved = page.waitForResponse((response) => response.request().method() === "POST");
  await page.getByRole("button", { name: "Save email choices" }).click();
  await saved;
  await page.reload();
  await expect(page.getByLabel("When a work on my watchlist goes on display")).toBeChecked({ checked: wanted.alerts });
  await expect(page.getByLabel("A summary of what is new in Alerts")).toBeChecked({ checked: wanted.digest });
}

/** What the operator's timer does every few minutes. */
const runMail = (request: APIRequestContext) =>
  request.post("/api/mail", { headers: { authorization: `Bearer ${BACKUP_TOKEN}` } });

test("the mail run does not exist for anyone without the token, or arriving through a proxy", async ({ request }) => {
  const authorization = `Bearer ${BACKUP_TOKEN}`;
  const attempts: Record<string, string>[] = [
    {},
    { authorization: "Bearer not-the-token" },
    { authorization, "x-forwarded-for": "203.0.113.9" },
  ];
  for (const headers of attempts) {
    expect((await request.post("/api/mail", { headers })).status(), JSON.stringify(headers)).toBe(404);
  }
  // Vercel's own way in (vercel.json), which only Vercel can keep the public out of.
  expect((await request.post("/api/mail/scheduled")).status()).toBe(404);
});

test("a member who asks and confirms is mailed a watchlist alert and a summary, and the link in the mail stops both", async ({
  browser,
  baseURL,
  request,
}) => {
  const [first, second] = await newToFifthAvenue(request, 2);
  const review = `Worth the stairs ${RUN}.`;
  // Off and on again: a run against a database that has seen this test starts a new week.
  await chooseMail(orla, { alerts: false, digest: false });
  const asked = (await mailTo(request, ORLA)).length;
  await chooseMail(orla, { alerts: true, digest: true });

  // Asking is not enough: the address is sent one message, and mail starts when its button is pressed.
  const notStarted = orla.getByText("Not started yet.");
  await expect(notStarted).toBeVisible();
  await expect.poll(async () => (await mailTo(request, ORLA)).length).toBe(asked + 1);
  const confirmation = (await mailTo(request, ORLA)).at(-1)!;
  expect(confirmation.subject).toBe("Confirm email from Verso");
  const reader = await openSession(browser, baseURL, null, errors);
  await reader.goto(confirmation.text.match(/\S+\/confirm-mail\/\S+/)![0]);
  await expect(reader.getByRole("heading", { name: "Start email from Verso?" })).toBeVisible();
  await orla.reload();
  await expect(notStarted).toBeVisible();
  await reader.getByRole("button", { name: "Start email" }).click();
  await expect(reader.getByRole("heading", { name: "Email from Verso is on." })).toBeVisible();
  await orla.reload();
  await expect(orla.getByLabel("When a work on my watchlist goes on display")).toBeChecked();
  await expect(notStarted).toHaveCount(0);
  const before = (await mailTo(request, ORLA)).length;

  await watch(orla, first!);
  await watch(orla, second!);
  const reviewed = await logSighting(orla, "woman-combing-her-hair-degas", { review });
  await pia.goto(reviewed);
  await pia.getByRole("button", { name: "♥ 0" }).click();
  await expect(pia.getByRole("button", { name: "♥ 1" })).toBeVisible();
  await logSighting(pia, first!.slug, { venue: "The Met Fifth Avenue" });

  expect((await runMail(request)).status()).toBe(200);
  await expect.poll(async () => (await mailTo(request, ORLA)).length).toBe(before + 2);
  const [alert, summary] = (await mailTo(request, ORLA)).slice(before);

  expect(alert!.subject).toBe(`${first!.title} is on display at The Met Fifth Avenue.`);
  expect(alert!.text).toContain(`${baseURL}/work/${first!.slug}`);
  expect(summary!.subject).toBe("One new thing on Verso");
  expect(summary!.text).toContain("@pia25 liked your review of");
  expect(summary!.text).not.toContain("is on display at");
  const link = alert!.text.match(/\S+\/unsubscribe\/\S+/)![0];
  expect(summary!.text).toContain(link);
  expect(alert!.headers).toEqual({ "List-Unsubscribe": `<${link}>` });

  // A second run has nothing left to say.
  expect(await (await runMail(request)).json()).toMatchObject({ digests: 0 });
  expect((await mailTo(request, ORLA)).length).toBe(before + 2);

  // The link works for someone who is not signed in, and only when they press the button.
  await reader.goto(link);
  await expect(reader.getByRole("heading", { name: "Stop email from Verso?" })).toBeVisible();
  await orla.goto("/me/settings");
  await expect(orla.getByLabel("When a work on my watchlist goes on display")).toBeChecked();
  await reader.getByRole("button", { name: "Stop all email" }).click();
  await expect(reader.getByRole("heading", { name: "No more email from Verso." })).toBeVisible();
  await reader.context().close();

  await orla.goto("/me/settings");
  await expect(orla.getByLabel("When a work on my watchlist goes on display")).not.toBeChecked();
  await expect(orla.getByLabel("A summary of what is new in Alerts")).not.toBeChecked();

  // The next thing that would have been mailed is only in Alerts.
  await logSighting(pia, second!.slug, { venue: "The Met Fifth Avenue" });
  expect((await runMail(request)).status()).toBe(200);
  await orla.goto("/notifications");
  // By address: two works can share a title.
  await expect(
    orla.locator(`a[href="/work/${second!.slug}"]`).filter({ hasText: "is on display at The Met Fifth Avenue." }).first(),
  ).toBeVisible();
  expect((await mailTo(request, ORLA)).length).toBe(before + 2);
});

import { expect, test as base, type APIRequestContext, type ConsoleMessage, type Page } from "@playwright/test";

/**
 * The suite runs against the demo dataset (`npm run db:demo`), on one server
 * and one database shared by every worker. Three rules keep it parallel-safe:
 *
 *   1. A spec file that writes owns its demo users, and no other file signs in
 *      as them (table below). Tests in one file run in order.
 *   2. Only auth, account, live and api-v1-social create accounts. Everything else
 *      signs in as a demo user its file owns.
 *   3. Assert on rows your test made, never on totals or empty states another
 *      file can change (feed order, like counts, queue lengths).
 *
 *   auth, account           new sign-ups, alex10, bea11
 *   live                    new sign-ups, two per project
 *   capture, sightings      marcus, caro12, dev13
 *   offline                 emeka14, fen15
 *   social, lists           tom, elena, greta16, hana17
 *   staff, export           priya (staff writes), ines, ivo18
 *   search                  juno19
 *   import                  kit20, lena21
 *   follows                 mo22, nils23
 *   mail                    orla24, pia25
 *   moderation              sami28, tuur29, uma30; priya on the rows these make
 *   api-v1                  vic31, wren32
 *   browse, smoke, nav      read-only: priya, jo
 */
export const DEMO_PASSWORD = "verso-demo";
/** What the suite's own server answers to at /api/backup. Nothing else uses it. */
export const BACKUP_TOKEN = "e2e-only-backup-token-0123456789abcdef";

/** Where the suite's stand-in mail provider listens (e2e/mail-listener.mjs). */
export const MAIL_PORT = Number(process.env.E2E_PORT ?? 3187) + 100;
/** Where e2e/stripe-stand-in.mjs listens. */
export const STRIPE_PORT = Number(process.env.E2E_PORT ?? 3187) + 200;

/** A 1x1 PNG to attach to a sighting. The app keeps every photo as a JPEG. */
export const PHOTO = {
  name: "wall.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64",
  ),
};

export type Mail = { to: string; subject: string; text: string; headers?: Record<string, string> };

/** Every message the app has sent to one address since the suite's servers started. */
export async function mailTo(request: APIRequestContext, address: string): Promise<Mail[]> {
  const response = await request.get(`http://localhost:${MAIL_PORT}/?to=${encodeURIComponent(address)}`);
  return (await response.json()) as Mail[];
}

export async function signIn(page: Page, handle: string, password = DEMO_PASSWORD) {
  await page.goto("/sign-in");
  await page.getByLabel("Handle or email").fill(handle);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("link", { name: "Alerts" })).toBeVisible();
}

export async function signOut(page: Page) {
  await page.goto("/me/settings");
  const done = page.waitForResponse((response) => response.request().method() === "POST");
  await page.getByRole("button", { name: "Sign out" }).click();
  await done;
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
}

export type Log = {
  rating?: string;
  review?: string;
  tags?: string;
  privateNote?: string;
  seenOn?: string;
  precision?: string;
  venue?: string;
  private?: boolean;
  reproduction?: boolean;
};

/** Logs a work from its page the way a visitor does, and returns the new sighting's path. */
export async function logSighting(page: Page, slug: string, log: Log = {}): Promise<string> {
  await page.goto(`/work/${slug}`);
  const mine = page.getByRole("list", { name: "Your sightings of this work" }).getByRole("link");
  const hrefs = () => mine.evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
  const before = await hrefs();

  await page.getByRole("button", { name: "Log this work" }).click();
  if (log.rating) await page.getByRole("button", { name: log.rating, exact: true }).click();
  if (log.seenOn) await page.getByLabel("When").fill(log.seenOn);
  if (log.precision) await page.getByLabel("How sure of the date").selectOption({ label: log.precision });
  if (log.venue) await page.getByLabel("Where").selectOption({ label: log.venue });
  if (log.review) await page.getByLabel("Review", { exact: true }).fill(log.review);
  if (log.tags) await page.getByLabel("Tags").fill(log.tags);
  if (log.privateNote) await page.getByLabel("Private note").fill(log.privateNote);
  if (log.private) await page.getByLabel("Keep this sighting private").check();
  if (log.reproduction) await page.getByLabel("I saw a reproduction, not the original").check();
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("button", { name: "Log this work" })).toBeVisible();

  // The work page lists the member's own sightings of it; the new one is the path that was not there.
  let created: string[] = [];
  await expect
    .poll(async () => (created = (await hrefs()).filter((href) => !before.includes(href))).length)
    .toBe(1);
  return created[0]!;
}

/**
 * What the browser and Next.js log when a request fails because the test
 * switched the context offline. Ignored from then to the end of that test: the
 * browser reports a failure after the fact, so one from the offline spell can
 * arrive once the network is back. A test that never goes offline still fails
 * on them.
 */
const OFFLINE_NETWORK_ERROR =
  /net::ERR_INTERNET_DISCONNECTED|net::ERR_FAILED|Failed to fetch RSC payload/;

/**
 * The browser reaches this machine and nothing else. The catalogue's pictures
 * live on the museums' servers: their bad minute is not our failure, and a test
 * run is no reason to load them. A spec with launch options of its own replaces
 * the config's, so it has to say this again.
 */
export const THIS_MACHINE_ONLY = "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost";

/**
 * A museum's picture, which the browser is not let out to fetch (playwright.config.ts),
 * or, on the live site, one the museum keeps from GitHub's machines. The Met does,
 * and still sends it to a person's browser.
 */
export const isMuseumPicture = (message: ConsoleMessage) =>
  message.text().includes("net::ERR_NAME_NOT_RESOLVED") ||
  (Boolean(process.env.VERSO_LIVE_URL) &&
    /^https:\/\/((images2?\.metmuseum|(thumb|upload)\.wikimedia)\.org|www\.artic\.edu)\//.test(message.location().url));

/**
 * The queue replaying with no session gets a 401 from /api/sightings, which is
 * the app working as designed (it keeps the entries), and which Chrome logs.
 */
function isRejectedSync(message: ConsoleMessage) {
  return (
    message.location().url.endsWith("/api/sightings") &&
    message.text().includes("status of 401")
  );
}

/**
 * `test` with two additions. Any page error, console error or CSP violation
 * fails the test, so a broken nonce or a hydration error cannot pass quietly.
 * And `page.route` is refused while the service worker is allowed: the worker
 * answers the page's requests itself once it is in control, so such a route
 * works only on a run fast enough to get in first.
 */
export const test = base.extend<{ failOnConsoleErrors: void }>({
  failOnConsoleErrors: [
    async ({ page, context, serviceWorkers }, use) => {
      const route = page.route.bind(page);
      page.route = (...args) => {
        if (serviceWorkers !== "block") {
          throw new Error(
            'page.route cannot hold or change a request the service worker has taken over. Put the test in a describe with test.use({ serviceWorkers: "block" }).',
          );
        }
        return route(...args);
      };
      const errors: string[] = [];
      let wentOffline = false;
      const setOffline = context.setOffline.bind(context);
      context.setOffline = async (value) => {
        wentOffline ||= value;
        await setOffline(value);
      };
      page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        if (wentOffline && OFFLINE_NETWORK_ERROR.test(message.text())) return;
        if (isRejectedSync(message) || isMuseumPicture(message)) return;
        errors.push(`console: ${message.text()}`);
      });
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

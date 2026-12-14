import { expect, test as base, type ConsoleMessage, type Page } from "@playwright/test";

/**
 * The suite runs against the demo dataset (`npm run db:demo`), on one server
 * and one database shared by every worker. Three rules keep it parallel-safe:
 *
 *   1. A spec file that writes owns its demo users, and no other file signs in
 *      as them (table below). Tests in one file run in order.
 *   2. Only auth.spec.ts creates accounts. Everything else signs in as a demo
 *      user its file owns.
 *   3. Assert on rows your test made, never on totals or empty states another
 *      file can change (feed order, like counts, queue lengths).
 *
 *   auth, account           new sign-ups, alex10, bea11
 *   capture, sightings      marcus, caro12, dev13
 *   offline                 emeka14, fen15
 *   social, lists           tom, elena, greta16, hana17
 *   staff, export           priya (staff writes), ines, ivo18
 *   search                  juno19
 *   import                  kit20, lena21
 *   follows                 mo22, nils23
 *   browse, smoke, nav      read-only: priya, jo
 */
export const DEMO_PASSWORD = "verso-demo";
/** What the suite's own server answers to at /api/backup. Nothing else uses it. */
export const BACKUP_TOKEN = "e2e-only-backup-token-0123456789abcdef";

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
 * `test` with one addition: any page error, console error or CSP violation
 * fails the test, so a broken nonce or a hydration error cannot pass quietly.
 */
export const test = base.extend<{ failOnConsoleErrors: void }>({
  failOnConsoleErrors: [
    async ({ page, context }, use) => {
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
        if (isRejectedSync(message)) return;
        errors.push(`console: ${message.text()}`);
      });
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

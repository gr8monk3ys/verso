import { expect, test as base, type Page } from "@playwright/test";

/**
 * The suite runs against the demo dataset (`npm run db:demo`), on one server
 * and one database shared by every worker. Three rules keep it parallel-safe:
 *
 *   1. A spec file that writes owns its demo users, and no other file signs in
 *      as them (table below). Tests in one file run in order.
 *   2. Sign-up is limited to 10 per 15 minutes for the whole server, so only
 *      auth.spec.ts creates accounts. Everything else signs in.
 *   3. Assert on rows your test made, never on totals or empty states another
 *      file can change (feed order, like counts, queue lengths).
 *
 *   auth, account           new sign-ups, alex10, bea11
 *   capture, sightings      marcus, caro12, dev13
 *   offline                 emeka14, fen15
 *   social, lists           tom, elena, greta16, hana17
 *   staff, export           priya (staff writes), ines, ivo18
 *   browse, smoke, nav      read-only: priya, jo
 */
export const DEMO_PASSWORD = "verso-demo";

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
 * `test` with one addition: any page error, console error or CSP violation
 * fails the test, so a broken nonce or a hydration error cannot pass quietly.
 */
export const test = base.extend<{ failOnConsoleErrors: void }>({
  failOnConsoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(`console: ${message.text()}`);
      });
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

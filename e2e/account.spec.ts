import { type Page } from "@playwright/test";
import { expect as baseExpect, signIn, test } from "./helpers";

// This file spends 1 of the server's 10 sign-ups per 15 minutes (auth.spec.ts spends 3).
const run = Date.now().toString(36);
const handle = `ac${run}`;
const password = "first-password-1";
const newPassword = "second-password-2";
const work = "/work/still-life-with-cake-peale";

// Pages like / and the post-delete redirect take several seconds on a
// production build of the full catalogue, so the 5 s default is too tight.
const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial", timeout: 90_000 });

async function saveSettings(page: Page) {
  const saved = page.waitForResponse(
    (response) => response.request().method() === "POST" && response.url().endsWith("/me/settings"),
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await saved;
}

test("profile edits show on the public profile", async ({ page, browser, baseURL }) => {
  await signIn(page, "alex10");
  await page.goto("/me/settings");
  await page.getByLabel("Name").fill(`Alex ${run}`);
  await page.getByLabel("Bio").fill(`Bio written in run ${run}`);
  await page.getByLabel("Home city").fill("Lisbon");
  await saveSettings(page);

  const visitor = await browser.newContext({ baseURL });
  const profile = await visitor.newPage();
  await profile.goto("/u/alex10");
  await expect(profile.getByRole("heading", { name: `Alex ${run}` })).toBeVisible();
  await expect(profile.getByText(`Bio written in run ${run}`)).toBeVisible();
  await expect(profile.getByText("@alex10 · Lisbon")).toBeVisible();
  await visitor.close();
});

test("a private diary is hidden from visitors and from followers' feeds until it is turned off", async ({
  page,
  browser,
  baseURL,
}) => {
  const review = `Seen again in run ${run}`;
  await signIn(page, "alex10");
  await page.goto(work);
  await page.getByRole("button", { name: "Log this work" }).click();
  await page.getByLabel("Review").fill(review);
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByText(review)).toBeVisible();

  const follower = await browser.newContext({ baseURL });
  const bea = await follower.newPage();
  await signIn(bea, "bea11");
  await bea.goto("/u/alex10");
  const follow = bea.getByRole("button", { name: "Follow", exact: true });
  if (await follow.isVisible()) {
    const followed = bea.waitForResponse((response) => response.request().method() === "POST");
    await follow.click();
    await followed;
  }
  await expect(bea.getByRole("button", { name: "Following" })).toBeVisible();

  const visitor = await browser.newContext({ baseURL });
  const anon = await visitor.newPage();

  const seenEverywhere = async () => {
    await anon.goto("/u/alex10/diary");
    await expect(anon.getByText(review)).toBeVisible();
    await bea.goto("/");
    await expect(bea.getByText(review)).toBeVisible();
  };
  await seenEverywhere();

  await page.goto("/me/settings");
  await page.getByLabel(/Private diary/).check();
  await saveSettings(page);

  await anon.goto("/u/alex10");
  await expect(anon.getByText("This diary is private.")).toBeVisible();
  await anon.goto(work);
  await expect(anon.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(anon.getByText(review)).toBeHidden();
  await bea.goto("/");
  await expect(bea.getByRole("heading", { name: "Recent" })).toBeVisible();
  await expect(bea.getByText(review)).toBeHidden();

  await page.goto("/me/settings");
  await page.getByLabel(/Private diary/).uncheck();
  await saveSettings(page);
  await seenEverywhere();

  await follower.close();
  await visitor.close();
});

test("a blocked user is listed in settings until unblocked", async ({ page }) => {
  await signIn(page, "alex10");
  await page.goto("/u/bea11");
  await page.getByText("Block or report").click();
  await page.getByRole("button", { name: "Block @bea11" }).click();
  await expect(page.getByRole("button", { name: "Unblock @bea11" })).toBeVisible();

  await page.goto("/me/settings");
  const entry = page.getByRole("listitem").filter({ hasText: "@bea11" });
  await expect(entry).toBeVisible();
  await entry.getByRole("button", { name: "Unblock" }).click();
  await expect(entry).toBeHidden();
});

test("a new account can change its password", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Handle").fill(handle);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL("/onboarding");

  await page.goto("/me/settings");
  await page.getByLabel("Current password").fill(password);
  await page.getByLabel("New password").fill(newPassword);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed.")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto("/sign-in");
  await page.getByLabel("Handle or email").fill(handle);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Those details don't match an account.")).toBeVisible();

  await signIn(page, handle, newPassword);
});

test("deleting the account removes the profile and the ability to sign in", async ({
  page,
  request,
}) => {
  await signIn(page, handle, newPassword);
  await page.goto("/me/settings");
  await page.getByLabel("Type your handle to confirm").fill(handle);
  await page.getByLabel("Password").last().fill(newPassword);
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL("/?deleted=1");

  expect((await request.get(`/u/${handle}`)).status()).toBe(404);
  await page.goto("/sign-in");
  await page.getByLabel("Handle or email").fill(handle);
  await page.getByLabel("Password").fill(newPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Those details don't match an account.")).toBeVisible();
});

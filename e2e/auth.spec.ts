import { createServer, type Server } from "node:http";
import { type Page } from "@playwright/test";
import { DEMO_PASSWORD, expect, signIn, signOut, test } from "./helpers";

const run = Date.now().toString(36);
const handle = `au${run}`;
const email = `${handle}@example.test`;
const password = "first-password-1";
const newPassword = "second-password-2";

test.describe.configure({ mode: "serial" });

// The server posts its outgoing mail here (VERSO_MAIL=webhook in playwright.config.ts).
const mailPort = Number(process.env.E2E_PORT ?? 3187) + 100;
const inbox: { to: string; text: string }[] = [];
let mailServer: Server;

test.beforeAll(async () => {
  mailServer = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      inbox.push(JSON.parse(body) as { to: string; text: string });
      response.end("ok");
    });
  });
  await new Promise<void>((resolve) => mailServer.listen(mailPort, resolve));
});

test.afterAll(async () => {
  await new Promise((resolve) => mailServer.close(resolve));
});

async function submitSignIn(page: Page, identifier: string, secret: string) {
  await page.getByLabel("Handle or email").fill(identifier);
  await page.getByLabel("Password").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function fillSignUp(page: Page, fields: { handle: string; email?: string; password: string }) {
  await page.goto("/sign-up");
  await page.getByLabel("Handle").fill(fields.handle);
  await page.getByLabel("Email (optional)").fill(fields.email ?? "");
  await page.getByLabel("Password").fill(fields.password);
  await page.getByRole("button", { name: "Create account" }).click();
}

test("a handle that is already taken is refused at sign-up", async ({ page }) => {
  await fillSignUp(page, { handle: "alex10", password: DEMO_PASSWORD });
  await expect(page.getByText("That handle is taken.")).toBeVisible();
  await expect(page).toHaveURL("/sign-up");
});

test("a handle with characters outside a-z, 0-9 and underscore is refused", async ({ page }) => {
  await fillSignUp(page, { handle: "not a handle!", password: DEMO_PASSWORD });
  await expect(page.getByText("Handles are 2–20 characters: a–z, 0–9, underscore.")).toBeVisible();
  await expect(page).toHaveURL("/sign-up");
});

test("a password under eight characters is stopped before the form is sent", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Handle").fill(handle);
  await page.getByLabel("Password").fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByLabel("Password")).toHaveJSProperty("validity.tooShort", true);
  await expect(page).toHaveURL("/sign-up");
});

test("signing up lands on onboarding, and a work marked Seen it shows undated on the diary", async ({
  page,
}) => {
  await fillSignUp(page, { handle, email, password });
  await expect(page).toHaveURL("/onboarding");
  await expect(page.getByRole("heading", { name: "Have you seen any of these?" })).toBeVisible();

  const firstWork = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Seen it" }) }).first();
  const title = (await firstWork.locator("p").first().innerText()).trim();
  const logged = page.waitForResponse(
    (response) => response.request().method() === "POST" && response.url().endsWith("/onboarding"),
  );
  await firstWork.getByRole("button", { name: "Seen it" }).click();
  await logged;

  await page.goto(`/u/${handle}/diary`);
  await expect(page.getByRole("heading", { name: /From memory, undated/ })).toBeVisible();
  await expect(page.getByRole("link", { name: title }).first()).toBeVisible();
  await page.goto(`/u/${handle}`);
  await expect(page.getByRole("link", { name: title }).first()).toBeVisible();
});

test("signing out ends the session", async ({ page }) => {
  await signIn(page, handle, password);
  await signOut(page);
  await page.goto("/me");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("a wrong password shows an error and does not sign in", async ({ page }) => {
  await page.goto("/sign-in");
  await submitSignIn(page, handle, "not-the-password");
  await expect(page.getByText("Those details don't match an account.")).toBeVisible();
  await expect(page).toHaveURL("/sign-in");
  await page.goto("/me");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("ten wrong passwords in a row lock that name out, and only that name", async ({ page }) => {
  // Nobody's account, so no other test's sign-in is caught by the lock.
  const stranger = `nobody${run}`;
  // A fresh page each time, so the message on screen is this attempt's answer.
  for (let attempt = 1; attempt <= 10; attempt++) {
    await page.goto("/sign-in");
    await submitSignIn(page, stranger, "not-the-password");
    await expect(page.getByText("Those details don't match an account.")).toBeVisible();
  }
  await page.goto("/sign-in");
  await submitSignIn(page, stranger, "not-the-password");
  await expect(page.getByText("Too many attempts. Try again in 15 minutes.")).toBeVisible();

  await submitSignIn(page, handle, password);
  await expect(page).toHaveURL("/");
  await signOut(page);
});

test("signing in works with the email address as well as the handle", async ({ page }) => {
  await signIn(page, email, password);
  await page.goto("/me/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("sign-in goes on to a same-origin next page", async ({ page }) => {
  await page.goto("/sign-in?next=/me/settings");
  await submitSignIn(page, handle, password);
  await expect(page).toHaveURL("/me/settings");
});

test("signing in from a work page lands back on that work", async ({ page }) => {
  const work = "/work/woman-combing-her-hair-degas";
  await page.goto(work);
  await page.getByRole("main").getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await submitSignIn(page, handle, password);
  await expect(page).toHaveURL(work);
  await expect(page.getByRole("button", { name: "Log this work" })).toBeVisible();
});

test("the header's sign-in link comes back to the page it was on", async ({ page }) => {
  await page.goto("/artist/edgar-degas");
  await page.getByRole("banner").getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await submitSignIn(page, handle, password);
  await expect(page).toHaveURL("/artist/edgar-degas");
  await expect(page.getByRole("link", { name: "Alerts" })).toBeVisible();
});

for (const path of ["/capture", "/me/export", "/me/queue", "/notifications"]) {
  test(`a signed-out visitor to ${path} is back on it once signed in`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await submitSignIn(page, handle, password);
    await expect(page).toHaveURL(path);
  });
}

for (const offSite of ["https://evil.example/phish", "//evil.example/phish"]) {
  test(`sign-in refuses to redirect to ${offSite}`, async ({ page }) => {
    await page.goto(`/sign-in?next=${encodeURIComponent(offSite)}`);
    await submitSignIn(page, handle, password);
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("link", { name: "Alerts" })).toBeVisible();
  });
}

for (const path of ["/me", "/capture", "/me/settings"]) {
  test(`a signed-out visitor to ${path} is sent to sign in`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });
}

test("a reset link sets a new password, replaces the old one, and works once", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await page.getByLabel("Handle or email").fill(handle);
  await page.getByRole("button", { name: "Send the link" }).click();
  await expect(page.getByText("If that matches an account, a reset link is on its way.")).toBeVisible();

  await expect.poll(() => inbox.some((mail) => mail.to === email)).toBe(true);
  const mail = inbox.find((message) => message.to === email)!;
  const link = mail.text.match(/https?:\/\/\S+\/reset\/\S+/)![0];

  await page.goto(link);
  await expect(page.getByText(`@${handle}`)).toBeVisible();
  await page.getByLabel("New password").fill(newPassword);
  await page.getByRole("button", { name: "Set password" }).click();
  await expect(page.getByRole("link", { name: "Alerts" })).toBeVisible();
  await signOut(page);

  await page.goto("/sign-in");
  await submitSignIn(page, handle, password);
  await expect(page.getByText("Those details don't match an account.")).toBeVisible();

  await page.goto(link);
  await expect(page.getByRole("heading", { name: "That link has expired." })).toBeVisible();

  await signIn(page, handle, newPassword);
});

import { expect, signIn, test } from "./helpers";

// Payments go to e2e/stripe-stand-in.mjs: no card, no account, no money.

test("the patron page says what it costs and asks a visitor to sign in", async ({ page }) => {
  await page.goto("/patron");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Become a patron");
  await expect(page.getByRole("link", { name: "Sign in to become a patron" })).toHaveAttribute("href", "/sign-in?next=/patron");
  await expect(page.getByRole("button", { name: /^Pay/ })).toHaveCount(0);
});

test("a member pays, dresses the profile, copies a list, and cancels", async ({ page, browser, baseURL }) => {
  await signIn(page, "marcus");
  await page.goto("/u/marcus/stats");
  await expect(page.getByRole("heading", { name: "When it was made" })).toHaveCount(0);
  await page.getByRole("link", { name: "Become a patron" }).click();

  await page.getByRole("button", { name: "Pay $19 a year" }).click();
  await page.getByRole("button", { name: "Pay", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("You are a patron");
  await expect(page.getByText(/^Renews on \d{4}-\d{2}-\d{2}, \$19 a year\.$/)).toBeVisible();

  await page.getByLabel("A work you have logged").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/u\/marcus$/);
  const visitor = await browser.newContext({ baseURL });
  const anon = await visitor.newPage();
  await anon.goto("/u/marcus");
  await expect(anon.getByText("Patron", { exact: true })).toBeVisible();
  await expect(anon.locator("figure figcaption a")).toHaveAttribute("href", /^\/work\//);
  await expect(anon.getByRole("link", { name: "Become a patron" })).toHaveCount(0);
  await visitor.close();

  await page.goto("/u/marcus/stats");
  await expect(page.getByRole("heading", { name: "When it was made" })).toBeVisible();

  await page.goto("/lists");
  const other = page.locator('main li a[href*="/list/"]:not([href^="/u/marcus/"]):not([aria-hidden])').first();
  const title = await other.innerText();
  await other.click();
  await page.getByRole("button", { name: "Copy this list to mine" }).click();
  await expect(page).toHaveURL(/\/u\/marcus\/list\//);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(page.getByText("· private")).toBeVisible();

  await page.goto("/patron");
  await page.getByRole("button", { name: "Card, receipts and cancelling" }).click();
  await page.getByRole("button", { name: "Cancel plan" }).click();
  await expect(page.getByText(/^Cancelled\. You are a patron until \d{4}-\d{2}-\d{2}\.$/)).toBeVisible();
});

test("an event that Stripe did not sign is refused", async ({ request }) => {
  const response = await request.post("/api/stripe", {
    data: { type: "customer.subscription.updated", data: { object: { customer: "cus_x" } } },
    headers: { "stripe-signature": "t=1,v1=00" },
  });
  expect(response.status()).toBe(400);
});

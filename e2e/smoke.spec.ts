import { expect, signIn, test } from "./helpers";

test("health reports the seeded catalogue", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", works: 10000 });
});

test("the home page renders under the production CSP", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  const policy = response?.headers()["content-security-policy"] ?? "";
  expect(policy).toMatch(/script-src 'self' 'nonce-[0-9a-f]{32}' 'strict-dynamic';/);
  expect(policy).not.toContain("unsafe-eval");
  await expect(page).toHaveTitle("Verso — log the art you see");
});

test("a demo user signs in and lands on the feed", async ({ page }) => {
  await signIn(page, "priya");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: "@priya" })).toBeVisible();
});

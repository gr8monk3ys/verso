import { expect, signIn, test } from "./helpers";

test("on a phone the tab bar carries the six destinations, Log in the middle", async ({ page }) => {
  await signIn(page, "priya");
  const bar = page.locator("nav.fixed");
  await expect(bar.getByRole("link")).toHaveText([
    /Feed/,
    /Popular/,
    /Log/,
    /Search/,
    /To rate/,
    /You/,
  ]);
  await bar.getByRole("link", { name: /Log/ }).click();
  await expect(page).toHaveURL("/capture");
});

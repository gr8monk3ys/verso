import { test } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * Pictures of the main screens, for a person to look at. CI keeps them as the
 * `ui-evidence` artifact. These two projects may load the museums' pictures,
 * and a picture that does not come is left out: nothing here can fail for it.
 */
const SCREENS: [name: string, path: string][] = [
  ["feed", "/"],
  ["popular", "/popular"],
  ["work", "/work/wheat-field-with-cypresses-gogh"],
  ["log", "/capture"],
  ["profile", "/u/priya"],
  ["stats", "/u/priya/stats"],
  ["search", "/search?q=monet"],
];

test("pictures of the main screens", async ({ page }, info) => {
  test.setTimeout(180_000);
  const shoot = async (name: string) => {
    // Pictures load as they come into view, so walk down the page first.
    await page.evaluate(async () => {
      for (let y = 0; y < Math.min(document.body.scrollHeight, 6000); y += 500) {
        window.scrollTo(0, y);
        await new Promise((done) => setTimeout(done, 80));
      }
      window.scrollTo(0, 0);
    });
    await page
      .waitForFunction(() => [...document.images].every((image) => image.complete), null, { timeout: 8_000 })
      .catch(() => {});
    const file = `ui-evidence/${info.project.name.replace("look-", "")}-${name}`;
    await page.screenshot({ path: `${file}.png` });
    await page.screenshot({ path: `${file}-full.png`, fullPage: true });
  };

  await page.goto("/");
  await shoot("home");
  await page.goto("/sign-up");
  await shoot("sign-up");
  await signIn(page, "priya");
  for (const [name, path] of SCREENS) {
    await page.goto(path);
    await shoot(name);
  }
  await page.goto("/u/priya/diary");
  await page.goto((await page.locator('a[href^="/sighting/"]').first().getAttribute("href")) ?? "/");
  await shoot("sighting");
});

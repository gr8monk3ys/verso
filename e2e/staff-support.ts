import { type Browser } from "@playwright/test";
import { signIn } from "./helpers";

/** A suffix that differs on every run, so a warm server never shows last run's rows. */
export const stamp = Date.now().toString(36);

/** A second, independent browser session signed in as `handle`. */
export async function sessionFor(browser: Browser, baseURL: string | undefined, handle: string) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await signIn(page, handle);
  return { context, page };
}

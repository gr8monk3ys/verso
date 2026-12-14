import { expect, logSighting, signIn, test } from "./helpers";
import { sessionFor, stamp } from "./staff-support";

const slug = "tiger-in-repose-barye";

test("a reported reply is removed by staff, its author appeals, and staff put it back", async ({ browser, baseURL, page }) => {
  const reply = `A reply to argue about ${stamp}`;
  const why = `It was a joke ${stamp}`;
  const tuur = await sessionFor(browser, baseURL, "tuur29");
  const sami = await sessionFor(browser, baseURL, "sami28");
  const visitor = await browser.newContext({ baseURL });
  const anon = await visitor.newPage();
  const path = await logSighting(tuur.page, slug, { review: `A review with a reply under it ${stamp}` });

  await sami.page.goto(path);
  await sami.page.getByPlaceholder("Say something").fill(reply);
  await sami.page.getByRole("button", { name: "Post" }).click();
  await expect(sami.page.getByText(reply)).toBeVisible();
  await expect(sami.page.getByText("Report this reply")).toHaveCount(0);

  await tuur.page.goto(path);
  await tuur.page.getByText("Report this reply").click();
  await tuur.page.getByLabel("What is wrong with this reply").selectOption({ label: "Harassment or abuse" });
  await tuur.page.getByRole("button", { name: "Send report" }).click();
  await expect(tuur.page.getByText("a person will look at this")).toBeVisible();

  await signIn(page, "priya");
  await page.goto("/internal/moderation");
  const filed = page.getByRole("listitem").filter({ hasText: reply });
  await expect(filed).toContainText("by @sami28");
  await expect(filed).toContainText("harassment");
  await expect(filed).toContainText("reported by @tuur29");
  await filed.getByRole("button", { name: "Remove the reply" }).click();
  await expect(filed).toHaveCount(0);

  for (const other of [anon, tuur.page]) {
    await other.goto(path);
    await expect(other.getByRole("heading", { name: "Replies", exact: true })).toBeVisible();
    await expect(other.getByText(reply)).toHaveCount(0);
  }

  await sami.page.goto("/notifications");
  await sami.page.getByRole("link", { name: "Staff removed a reply of yours. You can ask them to look again, once." }).first().click();
  await expect(sami.page).toHaveURL(path);
  await expect(sami.page.getByText("Staff removed this reply of yours. Only you can see it:")).toBeVisible();
  await expect(sami.page.getByText(reply)).toBeVisible();
  await sami.page.getByLabel("Why it should come back (optional)").fill(why);
  await sami.page.getByRole("button", { name: "Ask staff to look again" }).click();
  await expect(sami.page.getByText("You asked staff to look again. A person will read it.")).toBeVisible();
  await expect(sami.page.getByRole("button", { name: "Ask staff to look again" })).toHaveCount(0);

  await page.reload();
  const asked = page.getByRole("listitem").filter({ hasText: why });
  await expect(asked).toContainText(reply);
  await expect(asked).toContainText("by @sami28");
  await expect(asked).toContainText("hidden for: harassment");
  await asked.getByRole("button", { name: "Put it back" }).click();
  await expect(asked).toHaveCount(0);

  await anon.goto(path);
  await expect(anon.getByRole("heading", { name: "1 reply" })).toBeVisible();
  await expect(anon.getByText(reply)).toBeVisible();
  await sami.page.goto(path);
  await expect(sami.page.getByText(reply)).toBeVisible();
  await expect(sami.page.getByText("Staff removed this reply of yours.")).toHaveCount(0);
  await sami.page.goto("/notifications");
  await expect(sami.page.getByText("Staff looked again and put your reply back.").first()).toBeVisible();

  await Promise.all([tuur.context.close(), sami.context.close(), visitor.close()]);
});

test("a review staff hid tells its owner why, and an appeal staff turn down is the end of it", async ({ browser, baseURL, page }) => {
  const review = `A review to hide ${stamp}`;
  const why = `Nothing wrong with it ${stamp}`;
  const uma = await sessionFor(browser, baseURL, "uma30");
  const tuur = await sessionFor(browser, baseURL, "tuur29");
  const path = await logSighting(uma.page, slug, { review });

  await tuur.page.goto(path);
  await tuur.page.getByText("Report this review").click();
  await tuur.page.getByRole("button", { name: "Send report" }).click();
  await expect(tuur.page.getByText("a person will look at this")).toBeVisible();

  await signIn(page, "priya");
  await page.goto("/internal/moderation");
  const filed = page.getByRole("listitem").filter({ has: page.locator(`a[href="${path}"]`) });
  await filed.getByRole("button", { name: "Hide the review" }).click();
  await expect(filed).toHaveCount(0);

  await uma.page.goto(path);
  await expect(uma.page.getByText("Staff hid this review from other people after a report.")).toBeVisible();
  await expect(uma.page.getByText(review)).toBeVisible();
  await uma.page.getByLabel("Why it should come back (optional)").fill(why);
  await uma.page.getByRole("button", { name: "Ask staff to look again" }).click();
  await expect(uma.page.getByText("You asked staff to look again. A person will read it.")).toBeVisible();

  await page.reload();
  const asked = page.getByRole("listitem").filter({ hasText: why });
  await expect(asked).toContainText(review);
  await expect(asked).toContainText("by @uma30");
  await asked.getByRole("button", { name: "Keep it hidden" }).click();
  await expect(asked).toHaveCount(0);

  await uma.page.goto(path);
  await expect(uma.page.getByText("Staff have already looked at this again, and that decision stands.")).toBeVisible();
  await expect(uma.page.getByRole("button", { name: "Ask staff to look again" })).toHaveCount(0);
  await tuur.page.goto(path);
  await expect(tuur.page.locator(`a[href="/work/${slug}"]`).first()).toBeVisible();
  await expect(tuur.page.getByText(review)).toHaveCount(0);
  await uma.page.goto("/notifications");
  await expect(uma.page.getByText(/^Staff looked again and kept your review of .* hidden\.$/).first()).toBeVisible();

  await Promise.all([uma.context.close(), tuur.context.close()]);
});

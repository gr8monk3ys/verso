import type { Locator, Page } from "@playwright/test";
import { PHOTO, expect, signIn, test } from "./helpers";

// The catalogue is immutable, so a few well-known works are safe to name.
const DEGAS_WORK = { title: "Woman Combing Her Hair", slug: "woman-combing-her-hair-degas" };
const MET = "The Met Fifth Avenue";

// What the demo seed writes into reviews (scripts/lib/demo.mjs). Finding a
// review by these lines gives a work with a rating and a review no matter what
// other specs log while this one runs.
const DEMO_REVIEW =
  /Smaller than I expected|Third time seeing this|The label does it no favours|Hung too high|Went back twice|Not a great example|The paint handling|Overexposed by reproduction|Kept thinking about this|Technically astonishing|Everyone walks past this|Better in winter light/;

async function search(page: Page, query: string) {
  await page.goto("/search");
  await page.getByPlaceholder("Title, artist, medium…").fill(query);
  await page.getByRole("button", { name: "Search" }).click();
}

async function numberIn(locator: Locator) {
  return Number(((await locator.innerText()).match(/\d+/) ?? ["NaN"])[0]);
}

test.describe("signed out", () => {
  test("the home page says what Verso is and offers sign-up", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Log the art\s*you actually see\./);
    await expect(page.getByText("Verso is a diary for artworks.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Start your diary" })).toHaveAttribute("href", "/sign-up");
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Popular / })).toBeVisible();
    await expect(page.getByRole("heading", { name: "On now" })).toBeVisible();
  });

  test("the catalogue is browsable without an account", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Browse the catalogue" }).click();
    await expect(page).toHaveURL("/search");
    await expect(page.getByText(/First 60/)).toBeVisible();

    await page.goto("/artists");
    await expect(page.getByRole("heading", { name: "Artists", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "Edgar Degas" }).first().click();
    await expect(page.getByRole("heading", { name: "Edgar Degas", level: 1 })).toBeVisible();
  });
});

test.describe("museum pictures", () => {
  const MUSEUMS = /artic\.edu|metmuseum\.org|wikimedia\.org/;
  test.use({ serviceWorkers: "block" });

  test("a picture beside its title is not read out as the title again", async ({ page }) => {
    await page.route(MUSEUMS, (route) => route.fulfill({ contentType: PHOTO.mimeType, body: PHOTO.buffer }));
    for (const path of ["/", "/popular", "/search?q=vermeer"]) {
      await page.goto(path);
      const pictures = page.locator("main li a img");
      await expect(pictures.first()).toBeAttached();
      for (const picture of await pictures.all()) await expect(picture).toHaveAttribute("alt", "");
    }
    await page.goto(`/work/${DEGAS_WORK.slug}`);
    await expect(page.getByRole("img", { name: DEGAS_WORK.title }).first()).toBeVisible();
  });

  test("a picture the museum doesn't send leaves the back of the canvas, not a broken image", async ({ page }) => {
    // Nothing answers for the museums here (playwright.config.ts).
    await page.goto(`/work/${DEGAS_WORK.slug}`);
    await expect(page.getByRole("img", { name: DEGAS_WORK.title })).toHaveCount(0);
    await expect(page.locator(".plate-back").first()).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(DEGAS_WORK.title);
  });
});

test.describe("search", () => {
  test("finds a work by its title", async ({ page }) => {
    await search(page, "combing her hair");
    await expect(page.getByText(/for “combing her hair”/)).toBeVisible();
    await page.getByRole("link", { name: new RegExp(DEGAS_WORK.title) }).first().click();
    await expect(page).toHaveURL(`/work/${DEGAS_WORK.slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(DEGAS_WORK.title);
  });

  test("finds works by their artist and offers the artist as one destination", async ({ page }) => {
    await search(page, "degas");
    await expect(page.getByRole("heading", { name: "Artists" })).toBeVisible();
    const artist = page.getByRole("link", { name: /^Edgar Degas\s*\d+ works?$/ });
    await expect(artist).toBeVisible();
    await expect(page.getByText(/(First 60|\d+ works?) for “degas”/)).toBeVisible();
    await artist.click();
    await expect(page).toHaveURL("/artist/edgar-degas");
  });

  test("matching ignores case, word order and half-typed words", async ({ page }) => {
    for (const query of ["HONORÉ DE BALZAC", "balzac honoré", "balz honor"]) {
      await search(page, query);
      await expect(page.getByRole("link", { name: /Honoré de Balzac/ }).first()).toBeVisible();
    }
  });

  test("a query with no match offers to take down what the work was", async ({ page }) => {
    await search(page, "xqzvwkjh");
    await expect(page.getByText("Nothing matched.")).toBeVisible();
    await expect(page.getByRole("link", { name: "add it and log it now" })).toHaveAttribute("href", /^\/capture\/report\?title=/);
    await expect(page.getByText(/0 works for “xqzvwkjh”/)).toBeVisible();
  });

  test("a search can be narrowed to one venue", async ({ page }) => {
    await page.goto("/search?q=degas");
    await page.getByRole("link", { name: MET, exact: true }).click();
    await expect(page).toHaveURL(/venue=met-fifth-avenue/);
    await expect(page.getByRole("link", { name: /Edgar Degas/ }).first()).toBeVisible();
  });
});

test.describe("work page", () => {
  test("shows where the work is, its rating, the distribution and its reviews", async ({ page }) => {
    await page.goto("/u/priya/diary");
    const entry = page.locator("article").filter({ has: page.getByText(DEMO_REVIEW) }).first();
    const links = entry.locator('a[href^="/work/"]');
    const title = (await links.nth(1).innerText()).trim();
    await links.nth(1).click();

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.getByText(/\d\.\d · \d+ ratings?/)).toBeVisible();
    await expect(page.getByText(/^On view at/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Ratings" })).toBeVisible();
    await expect(page.getByTitle(/ stars · \d+/)).toHaveCount(10);
    await expect(page.getByRole("heading", { name: "Reviews" })).toBeVisible();
    await expect(page.getByText("Nobody has written about this yet.")).toBeHidden();
    await expect(page.getByText(DEMO_REVIEW).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" }).last()).toBeVisible();
  });

  test("links through to the artist and to the venue it hangs in", async ({ page }) => {
    await page.goto(`/work/${DEGAS_WORK.slug}`);
    await expect(page.getByText(/^On view at The Met Fifth Avenue, Gallery \d+\./)).toBeVisible();

    await page.getByRole("link", { name: MET, exact: true }).click();
    await expect(page.getByRole("heading", { name: MET, level: 1 })).toBeVisible();

    await page.goBack();
    await page.getByRole("main").getByRole("link", { name: "Edgar Degas" }).click();
    await expect(page.getByRole("heading", { name: "Edgar Degas", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(DEGAS_WORK.title) }).first()).toBeVisible();
  });

  test("a work from a venue listing shows either its rating or that it has none", async ({ page }) => {
    await page.goto("/venue/met-fifth-avenue");
    const first = page.getByRole("heading", { name: "On view", exact: true }).locator("..").getByRole("link").first();
    await first.click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(/\d\.\d · \d+ ratings?|No ratings yet/)).toBeVisible();
  });
});

test.describe("artists", () => {
  test("the artist page shows the oeuvre on view room by room, with no progress for a stranger", async ({ page }) => {
    await page.goto("/artist/edgar-degas");
    await expect(page.getByRole("heading", { name: "Edgar Degas", level: 1 })).toBeVisible();
    await expect(page.getByText(/1834–1917 · \d+ works on view/)).toBeVisible();
    await expect(
      page.getByRole("listitem").filter({ has: page.getByRole("link", { name: DEGAS_WORK.title }) }).getByText(/^Gallery \d+$/),
    ).toBeVisible();
    await expect(page.getByText("Your progress")).toBeHidden();
  });

  test("the artists index leads with the largest bodies of work", async ({ page }) => {
    await page.goto("/artists");
    await expect(page.getByRole("heading", { name: "Largest bodies of work" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "A–Z" })).toBeVisible();
    await expect(page.getByText(/\d[\d,]* artists with more than one work on view/)).toBeVisible();
    await page.getByRole("heading", { name: "Largest bodies of work" }).locator("..").getByRole("link").first().click();
    await expect(page).toHaveURL(/\/artist\//);
  });

  test("a signed-in visitor sees how much of an artist's oeuvre they have seen", async ({ page }) => {
    await signIn(page, "priya");
    await page.goto("/u/priya");
    await page.getByRole("heading", { name: "Most seen artists" }).locator("..").getByRole("link").first().click();

    const progress = page.getByRole("progressbar");
    await expect(progress).toHaveAttribute("aria-label", /^\d+ of \d+ works seen$/);
    const seen = Number(await progress.getAttribute("aria-valuenow"));
    const total = Number(await progress.getAttribute("aria-valuemax"));
    expect(seen).toBeGreaterThan(0);
    expect(total).toBeGreaterThanOrEqual(seen);
    await expect(page.getByText(`${seen} of ${total}`, { exact: true })).toBeVisible();
  });
});

test.describe("venues", () => {
  test("a venue page lists what is on the wall, room by room", async ({ page }) => {
    await page.goto("/venue/met-fifth-avenue");
    await expect(page.getByRole("heading", { name: MET, level: 1 })).toBeVisible();
    await expect(page.getByText(/[\d,]+ works believed on view/)).toBeVisible();
    await expect(page.getByText(/\d+ rooms?$/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Search this collection" })).toHaveAttribute(
      "href",
      "/search?venue=met-fifth-avenue",
    );

    const row = page.getByRole("link", { name: /Gallery \d+/ }).first();
    const room = ((await row.innerText()).match(/Gallery \d+/) ?? [""])[0];
    await row.click();
    await expect(page.getByText(new RegExp(`^On view at ${MET}, ${room}\\.`))).toBeVisible();
  });
});

test.describe("exhibitions", () => {
  // The headings the index uses, and what each show's own page must say.
  const STATUS: Record<string, RegExp> = {
    "On now — closing": /^on now · until \d{1,2} \w+ \d{4}$/,
    Ongoing: /^ongoing$/,
    "Opening soon": /^opens \d{1,2} \w+ \d{4}$/,
    "Recently closed": /^closed$/,
  };

  test("each group on the index agrees with the status on its exhibition page", async ({ page }) => {
    await page.goto("/exhibitions");
    const headings = await page.getByRole("heading", { level: 2 }).allTextContents();
    const groups = headings.filter((heading) => heading in STATUS);
    expect(groups.length).toBeGreaterThan(0);

    for (const group of groups) {
      await page.goto("/exhibitions");
      const section = page.locator("section").filter({ has: page.getByRole("heading", { name: group }) });
      const link = section.getByRole("link").first();
      const title = await link.innerText();
      await link.click();
      await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
      await expect(page.getByText(STATUS[group]!)).toBeVisible();
    }
  });

  test("an exhibition page rolls its sightings up", async ({ page }) => {
    await page.goto("/exhibitions");
    await page.getByRole("listitem").filter({ hasText: /[1-9]\d* works? logged/ }).first().getByRole("link").first().click();

    const tile = (label: string) => page.getByText(label, { exact: true }).locator("..");
    await expect(tile("visitors logging")).toBeVisible();
    await expect(tile("sightings")).toBeVisible();
    await expect(tile("average rating")).toBeVisible();

    const inShow = page.getByRole("heading", { name: "In the show" }).locator("..").getByRole("link");
    const works = await numberIn(tile("works"));
    expect(works).toBeGreaterThan(0);
    await expect(inShow).toHaveCount(works);
    await expect(page.getByRole("heading", { name: /sightings? from this show$/ })).toBeVisible();
  });
});

test.describe("popular", () => {
  test("the chart ranks works by how many people logged them", async ({ page }) => {
    await page.goto("/popular");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Popular (this week|this month|of all time|.+)$/);
    await expect(page.getByText(/Ranked by how many different people logged each work/)).toBeVisible();
    const chart = page.getByRole("list").filter({ has: page.getByText(/\d+ loggers?/) });
    await expect(chart.getByRole("listitem").first()).toContainText("1");
    await expect(chart.getByRole("listitem").first().getByText(/\d+ loggers?/)).toBeVisible();
    await chart.getByRole("listitem").first().getByRole("link").first().click();
    await expect(page).toHaveURL(/\/work\//);
  });
});

test.describe("not found", () => {
  // The shared `test` fails on any console error, and Chrome logs every 404
  // document as one, so the response is read directly instead of navigated to.
  for (const path of [
    "/work/no-such-work-anywhere",
    "/u/no-such-person",
    "/exhibition/no-such-show",
    "/artist/no-such-artist",
    "/venue/no-such-venue",
    "/u/priya/year/1850",
  ]) {
    test(`${path} answers 404 with the not-found page`, async ({ request }) => {
      const response = await request.get(path);
      expect(response.status()).toBe(404);
      const html = await response.text();
      expect(html).toContain("<title>Not here — Verso</title>");
      expect(html).toContain("Not on this wall.");
      expect(html).toContain("in storage, on loan, or not yet ingested");
      expect(html).toContain("Search the catalogue");
    });
  }
});

test.describe("keyboard", () => {
  async function tabTo(page: Page, target: Locator) {
    for (let presses = 0; presses < 60; presses++) {
      if (await target.evaluate((element) => element === document.activeElement)) return;
      await page.keyboard.press("Tab");
    }
    throw new Error(`Tab never reached ${target}`);
  }

  async function showsFocus(target: Locator) {
    return target.evaluate((element) => {
      const look = () => {
        const style = getComputedStyle(element);
        return [style.outlineStyle, style.outlineWidth, style.borderColor, style.boxShadow].join("|");
      };
      const target = element as HTMLElement;
      target.style.transition = "none";
      const focused = look();
      target.blur();
      const blurred = look();
      target.focus();
      target.style.transition = "";
      return focused !== blurred;
    });
  }

  test("home to search to a work can be done with the keyboard alone, with focus always visible", async ({ page }) => {
    await page.goto("/");
    const browse = page.getByRole("link", { name: "Browse the catalogue" });
    await tabTo(page, browse);
    expect(await showsFocus(browse)).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/search");

    const box = page.getByPlaceholder("Title, artist, medium…");
    await tabTo(page, box);
    expect(await showsFocus(box)).toBe(true);
    await page.keyboard.type("combing her hair");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/q=combing/);

    const result = page.getByRole("link", { name: new RegExp(DEGAS_WORK.title) }).first();
    await tabTo(page, result);
    expect(await showsFocus(result)).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`/work/${DEGAS_WORK.slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(DEGAS_WORK.title);
  });
});

test("help and safety keeps the two addresses the app stores link to", async ({ page }) => {
  await page.goto("/terms");
  await page.getByRole("link", { name: "help and safety", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Help and safety");
  await expect(page.locator("#delete-account")).toHaveText("Delete your account");
  await expect(page.locator("#child-safety")).toHaveText("Child safety");
});

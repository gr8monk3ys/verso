import { expect, test } from "./helpers";

const WORK = "/work/woman-combing-her-hair-degas";

test.describe("machine surfaces", () => {
  test("robots.txt allows the site, hides the private paths and points at the sitemap", async ({ request, baseURL }) => {
    const response = await request.get("/robots.txt");
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).toMatch(/User-Agent: \*/i);
    expect(body).toMatch(/^Allow: \/$/im);
    for (const path of ["/internal/", "/me/", "/api/", "/reset/", "/forgot"]) {
      expect(body).toContain(`Disallow: ${path}`);
    }
    expect(body).toContain(`Sitemap: ${baseURL}/sitemap.xml`);
  });

  test("sitemap.xml is well-formed, absolute, and lists public pages but not private ones", async ({ request, baseURL }) => {
    const response = await request.get("/sitemap.xml");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("xml");
    const xml = await response.text();
    expect(xml).toMatch(/^<\?xml[^>]*\?>\s*<urlset[^>]*>/);
    expect(xml.trim()).toMatch(/<\/urlset>$/);

    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]!);
    expect(locs.length).toBeGreaterThan(1000);
    expect(locs.every((loc) => loc.startsWith(`${baseURL}/`))).toBe(true);
    expect(new Set(locs).size).toBe(locs.length);
    expect(locs).toContain(`${baseURL}${WORK}`);
    expect(locs).toContain(`${baseURL}/u/priya`);
    expect(locs).toContain(`${baseURL}/artist/edgar-degas`);
    expect(locs).toContain(`${baseURL}/venue/met-fifth-avenue`);
    expect(locs.filter((loc) => /\/(me|internal|api|sighting|sign-in|sign-up)(\/|$)/.test(loc))).toEqual([]);
  });

  test("the health endpoint reports the catalogue is loaded", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok" });
  });

  test("the web manifest is linked from the page and describes an installable app", async ({ page, request }) => {
    await page.goto("/");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBeTruthy();
    const response = await request.get(href!);
    expect(response.status()).toBe(200);
    const manifest = await response.json();
    expect(manifest.name).toBeTruthy();
    expect(manifest.start_url).toBeTruthy();
    expect(manifest.icons.length).toBeGreaterThan(0);
  });
});

test.describe("Open Graph images", () => {
  async function pngSize(page: import("@playwright/test").Page, path: string) {
    await page.goto(path);
    const src = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(src).toBeTruthy();
    const response = await page.request.get(src!);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/png");
    const bytes = await response.body();
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const declared = [
      await page.locator('meta[property="og:image:width"]').getAttribute("content"),
      await page.locator('meta[property="og:image:height"]').getAttribute("content"),
    ];
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), declared };
  }

  for (const [name, path] of [
    ["the home page", "/"],
    ["a work", WORK],
    ["a profile", "/u/priya"],
    ["a Year in Art", "/u/priya/year/2150"],
  ] as const) {
    test(`${name} has a 1200 by 630 PNG preview`, async ({ page }) => {
      const { width, height, declared } = await pngSize(page, path);
      expect({ width, height }).toEqual({ width: 1200, height: 630 });
      expect(declared).toEqual(["1200", "630"]);
    });
  }
});

test.describe("page metadata", () => {
  const PAGES = [
    { path: "/", title: /^Verso — log the art you see$/ },
    { path: WORK, title: /^Woman Combing Her Hair, Edgar Degas — Verso$/ },
    { path: "/artist/edgar-degas", title: /^Edgar Degas — Verso$/ },
    { path: "/venue/met-fifth-avenue", title: /^The Met Fifth Avenue — Verso$/ },
    { path: "/u/priya", title: /^Priya Raghunathan \(@priya\) — Verso$/ },
    { path: "/popular", title: /^Popular · Verso$/ },
    { path: "/artists", title: /^Artists · Verso$/ },
    { path: "/exhibitions", title: /^Exhibitions · Verso$/ },
  ];

  for (const { path, title } of PAGES) {
    test(`${path} has its own title, description, canonical link and share card`, async ({ page, baseURL }) => {
      await page.goto(path);
      await expect(page).toHaveTitle(title);
      const meta = (selector: string) => page.locator(selector).getAttribute("content");
      expect((await meta('meta[name="description"]'))?.length).toBeGreaterThan(20);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${baseURL}${path === "/" ? "" : path}`);
      expect(await meta('meta[property="og:title"]')).toBe(await page.title());
      const shared = await meta('meta[property="og:description"]');
      expect(shared?.length).toBeGreaterThan(20);
      if (path !== "/") expect(shared).toBe(await meta('meta[name="description"]'));
      expect(await meta('meta[property="og:site_name"]')).toBe("Verso");
      expect(await meta('meta[name="twitter:card"]')).toBe("summary_large_image");
    });
  }

  test("an exhibition page is titled with the exhibition", async ({ page, baseURL }) => {
    await page.goto("/exhibitions");
    const link = page.locator('main a[href^="/exhibition/"]').first();
    const [title, href] = [(await link.innerText()).trim(), await link.getAttribute("href")];
    await page.goto(href!);
    await expect(page).toHaveTitle(`${title} — Verso`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${baseURL}${href}`);
  });

  test("pages that carry a query string still point at one canonical address", async ({ page, baseURL }) => {
    await page.goto(`${WORK}?utm_source=newsletter`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `${baseURL}${WORK}`);
  });
});

test.describe("security headers", () => {
  test("a page response carries the hardening headers as well as the CSP", async ({ request }) => {
    const headers = (await request.get("/")).headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(headers["permissions-policy"]).toContain("geolocation=()");
    expect(headers["permissions-policy"]).toContain("microphone=()");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"]).toContain("object-src 'none'");
  });

  test("each request gets its own CSP nonce", async ({ request }) => {
    const nonce = async () => (await request.get("/")).headers()["content-security-policy"]?.match(/'nonce-([^']+)'/)?.[1];
    const [first, second] = [await nonce(), await nonce()];
    expect(first).toBeTruthy();
    expect(first).not.toBe(second);
  });

  test("the staff area is not reachable signed out", async ({ page }) => {
    await page.goto("/internal");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Finternal|\/sign-in\?next=\/internal/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByText("staff ·")).toBeHidden();
  });

  test("staff pages and the data export are never cached", async ({ request }) => {
    for (const path of ["/internal", "/api/export"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.headers()["cache-control"]).toBe("private, no-store");
    }
  });
});

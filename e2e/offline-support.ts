import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const VENUE = { id: 1, slug: "met-fifth-avenue", name: "The Met Fifth Avenue" };

export type Work = { id: number; title: string };

/**
 * Works whose title is unique in the venue however it is capitalised (the
 * search does not tell "Virgin and child" from eight "Virgin and Child"s) and
 * plain enough to display unchanged, picked at random so neither a repeated run nor a parallel one
 * finds another's sightings in the diary.
 */
export async function pickWorks(request: APIRequestContext, count: number): Promise<Work[]> {
  const response = await request.get(`/api/catalogue?venue=${VENUE.slug}&full`);
  const { works } = (await response.json()) as { works: Work[] };
  const seen = new Map<string, number>();
  for (const work of works) {
    const title = work.title.toLowerCase();
    seen.set(title, (seen.get(title) ?? 0) + 1);
  }
  const plain = works.filter(
    (work) =>
      /^[A-Za-z]+( [A-Za-z]+){1,4}$/.test(work.title) && seen.get(work.title.toLowerCase()) === 1,
  );
  const start = Math.floor(Math.random() * plain.length);
  const picked = Array.from({ length: count }, (_, index) => plain[(start + index * 101) % plain.length]);
  return picked.filter((work): work is Work => work !== undefined);
}

/** One such work. */
export async function pickWork(request: APIRequestContext): Promise<Work> {
  const [work] = await pickWorks(request, 1);
  if (!work) throw new Error("the venue has no work with a plain unique title");
  return work;
}

/**
 * Already signed in, on the capture screen, with the service worker in control of the
 * page and the venue's on-view list saved on the device: the state of someone
 * who opened the app on the way in, while they still had signal.
 */
export async function arriveAtVenue(page: Page) {
  await page.goto("/capture");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await page.getByLabel("Venue").selectOption({ label: VENUE.name });
  await expect
    .poll(() =>
      page.evaluate(
        (key) =>
          new Promise<number>((resolve, reject) => {
            const open = indexedDB.open("verso");
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const request = db.transaction("catalogue").objectStore("catalogue").get(key);
              request.onsuccess = () => {
                db.close();
                resolve(request.result?.works.length ?? 0);
              };
            };
          }),
        `venue:${VENUE.slug}`,
      ),
    )
    .toBeGreaterThan(1000);
}

/** The capture screen's own list of what this visit has logged. */
export function thisVisit(page: Page) {
  return page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "This visit" }) })
    .getByRole("listitem");
}

/** Finds a work in the capture search box, taps its Log button and waits for the screen to say it is logged. */
export async function logFromSearch(page: Page, title: string) {
  await page.getByPlaceholder("Search this venue").fill(title);
  const row = page.getByRole("listitem").filter({ has: page.getByText(title, { exact: true }) });
  await row.getByRole("button", { name: "Log" }).click();
  await expect(thisVisit(page).filter({ hasText: title }).first()).toBeVisible();
}

/**
 * Makes the device's storage slow to open, as on an old phone with a full
 * disk, until the next page load.
 */
export async function slowStorage(page: Page, delayMs: number) {
  await page.evaluate((delay) => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args: Parameters<IDBFactory["open"]>) {
      const real = open.apply(this, args);
      const late = { result: undefined as IDBDatabase | undefined, error: null as DOMException | null } as {
        result: IDBDatabase | undefined;
        error: DOMException | null;
        onsuccess?: () => void;
        onerror?: () => void;
        onupgradeneeded?: () => void;
      };
      real.onupgradeneeded = () => {
        late.result = real.result;
        late.onupgradeneeded?.();
      };
      real.onerror = () => {
        late.error = real.error;
        late.onerror?.();
      };
      real.onsuccess = () =>
        setTimeout(() => {
          late.result = real.result;
          late.onsuccess?.();
        }, delay);
      return late as unknown as IDBOpenDBRequest;
    };
  }, delayMs);
}

export function queuedOnDevice(page: Page) {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open("verso");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const request = db.transaction("sighting-queue").objectStore("sighting-queue").getAll();
          request.onsuccess = () => {
            db.close();
            resolve(request.result.map((item: { workTitle: string }) => item.workTitle));
          };
        };
      }),
  );
}

/** How many diary entries of this work the user has right now. */
export async function diaryEntries(page: Page, handle: string, title: string) {
  await page.goto(`/u/${handle}/diary`);
  await expect(page.getByRole("heading", { name: /diary/ })).toBeVisible();
  const entries = page
    .getByRole("article")
    .filter({ has: page.getByRole("link", { name: title, exact: true }) });
  return { entries, count: await entries.count() };
}

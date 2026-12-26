import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { DEMO_PASSWORD, expect, PHOTO, signIn, test } from "./helpers";
import { pickWork, VENUE } from "./offline-support";

/** What the phone app relies on. A phone that never updates keeps calling these, so a change here is a break. */

test.describe.configure({ mode: "serial" });

async function phone(request: APIRequestContext, handle: string) {
  const response = await request.post("/api/v1/session", { data: { identifier: handle, password: DEMO_PASSWORD } });
  expect(response.status()).toBe(200);
  // The token is all a phone gets: no cookie a browser would send by itself.
  expect(response.headers()["set-cookie"]).toBeUndefined();
  const { token, user } = await response.json();
  expect(user).toEqual({ id: expect.any(Number), handle, displayName: expect.any(String) });
  const headers = { authorization: `Bearer ${token}` };
  return {
    headers,
    log: async (data: object) => request.post("/api/v1/sightings", { headers, data }),
    edit: async (id: number, data: object) => request.patch(`/api/v1/sightings/${id}`, { headers, data }),
    diary: async () => (await (await request.get("/api/v1/sightings", { headers })).json()).sightings,
  };
}

test("a wrong password and a made-up token get nothing", async ({ request }) => {
  const wrong = await request.post("/api/v1/session", { data: { identifier: "wren32", password: "not it" } });
  expect(wrong.status()).toBe(401);
  expect(await wrong.json()).toEqual({ error: "Those details don't match an account." });
  for (const authorization of ["Bearer nonsense", `Bearer ${"0".repeat(64)}`, "Basic d3Jlbjp4"]) {
    expect((await request.get("/api/v1/sightings", { headers: { authorization } })).status()).toBe(401);
  }
  expect((await request.get("/api/v1/sightings")).status()).toBe(401);
});

test("a token that has ended does not fall back to the browser's cookie", async ({ page }) => {
  await signIn(page, "wren32");
  expect((await page.request.get("/api/v1/session")).status()).toBe(200);
  const headers = { authorization: `Bearer ${"0".repeat(64)}` };
  expect((await page.request.get("/api/v1/session", { headers })).status()).toBe(401);
});

test("signing out ends that phone's session", async ({ request }) => {
  const one = await phone(request, "wren32");
  const two = await phone(request, "wren32");
  expect((await request.delete("/api/v1/session", { headers: one.headers })).status()).toBe(204);
  expect((await request.get("/api/v1/session", { headers: one.headers })).status()).toBe(401);
  expect((await request.get("/api/v1/session", { headers: two.headers })).status()).toBe(200);
});

test("venues and a venue's whole list are there to keep", async ({ request }) => {
  const { venues } = await (await request.get("/api/v1/venues")).json();
  expect(venues).toContainEqual(expect.objectContaining({ id: VENUE.id, slug: VENUE.slug, name: VENUE.name }));
  const { works } = await (await request.get(`/api/v1/catalogue?venue=${VENUE.slug}&full`)).json();
  expect(works[0]).toEqual(
    expect.objectContaining({ id: expect.any(Number), title: expect.any(String), artist: expect.any(String), haystack: expect.any(String) }),
  );
});

test("a sighting from the phone arrives once, and an edit on both sides asks", async ({ page, request }) => {
  const vic = await phone(request, "vic31");
  const work = await pickWork(request);
  const upload = { clientUuid: randomUUID(), workId: work.id, venueId: VENUE.id, seenOn: "2026-12-20", source: "capture" };
  const first = (await (await vic.log(upload)).json()).sighting;
  const again = (await (await vic.log(upload)).json()).sighting;
  expect(again).toEqual(first);
  expect(first).toEqual(
    expect.objectContaining({
      clientUuid: upload.clientUuid,
      work: expect.objectContaining({ id: work.id, title: work.title }),
      venue: { id: VENUE.id, name: VENUE.name },
      seenOn: "2026-12-20",
      rating: null,
      review: null,
      photo: null,
    }),
  );
  expect((await vic.diary()).filter((item: { clientUuid: string }) => item.clientUuid === upload.clientUuid)).toHaveLength(1);

  // Rated on the web, while the phone, with no signal, wrote a review and another rating.
  await signIn(page, "vic31");
  await page.goto(`/sighting/${first.id}/edit`);
  await page.getByRole("button", { name: "3 stars", exact: true }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(`/sighting/${first.id}`);

  const review = await vic.edit(first.id, { base: { review: null }, changes: { review: "From the phone." } });
  expect((await review.json()).sighting).toEqual(expect.objectContaining({ rating: 6, review: "From the phone." }));

  const clash = await vic.edit(first.id, { base: { rating: null }, changes: { rating: 9 } });
  expect(clash.status()).toBe(409);
  expect(await clash.json()).toEqual(
    expect.objectContaining({ clashes: ["rating"], sighting: expect.objectContaining({ rating: 6 }) }),
  );
  expect((await vic.edit(first.id, { base: { rating: 6 }, changes: { rating: 9 } })).status()).toBe(200);
  await page.reload();
  await expect(page.getByText("From the phone.")).toBeVisible();
});

test("a photo is stored once and shown to its owner", async ({ request }) => {
  const vic = await phone(request, "vic31");
  const work = await pickWork(request);
  const { sighting } = await (await vic.log({ clientUuid: randomUUID(), workId: work.id, isPrivate: true })).json();
  const put = (headers: object, data: Buffer) =>
    request.put(`/api/v1/sightings/${sighting.id}/photo`, { headers: { ...headers, "content-type": "image/png" }, data });

  expect((await put(vic.headers, Buffer.from("not a picture"))).status()).toBe(422);
  const first = (await (await put(vic.headers, PHOTO.buffer)).json()).sighting.photo;
  const again = (await (await put(vic.headers, PHOTO.buffer)).json()).sighting.photo;
  expect(again).toBe(first);
  expect((await request.get(first, { headers: vic.headers })).status()).toBe(200);
  expect((await request.get(first)).status()).toBe(404);

  const wren = await phone(request, "wren32");
  expect((await put(wren.headers, PHOTO.buffer)).status()).toBe(404);
  expect((await wren.edit(sighting.id, { base: { rating: null }, changes: { rating: 1 } })).status()).toBe(404);
});

test("a work typed off the label is logged, and nonsense is refused for good", async ({ request }) => {
  const vic = await phone(request, "vic31");
  const typed = { clientUuid: randomUUID(), missing: { title: "Unlisted Bronze from a phone", artist: "Nobody Known" } };
  const first = (await (await vic.log(typed)).json()).sighting;
  expect(first.work.title).toBe("Unlisted Bronze from a phone");
  expect((await (await vic.log(typed)).json()).sighting.id).toBe(first.id);

  for (const bad of [
    { clientUuid: randomUUID() },
    { clientUuid: randomUUID(), workId: 1, missing: { title: "Both" } },
    { clientUuid: randomUUID(), workId: 2147483000 },
    { workId: 1 },
  ]) {
    const response = await vic.log(bad);
    expect(response.status()).toBe(422);
    expect(await response.json()).toEqual({ error: expect.any(String) });
  }
  expect((await vic.edit(first.id, { base: {}, changes: { rating: 4 } })).status()).toBe(422);
});

import { randomUUID } from "node:crypto";
// Requests only, no page: a phone has no browser, and these run where there is none.
import { expect, test, type APIRequestContext, type APIResponse } from "@playwright/test";
import { DEMO_PASSWORD, PHOTO } from "./helpers";
import { pickWork, VENUE } from "./offline-support";

/** The half of /api/v1 behind the phone's feed, search, profiles, lists, alerts and account. */


/** Whatever the server sent; each test says what it expects of it. */
type Json = Awaited<ReturnType<APIResponse["json"]>>;

function as(request: APIRequestContext, token: string) {
  const headers = { authorization: `Bearer ${token}` };
  const call = async (method: string, path: string, data?: object) => {
    const response = await request.fetch(`/api/v1${path}`, { method, headers, data });
    return { status: response.status(), body: (await response.json().catch(() => null)) as Json };
  };
  return {
    headers,
    call,
    get: async (path: string) => (await call("GET", path)).body,
    /** Logs a work and returns the Sighting. */
    log: async (data: object) =>
      (await call("POST", "/sightings", { clientUuid: randomUUID(), venueId: VENUE.id, ...data })).body.sighting as Json,
  };
}

async function phone(request: APIRequestContext, handle: string, password = DEMO_PASSWORD) {
  const response = await request.post("/api/v1/session", { data: { identifier: handle, password } });
  expect(response.status()).toBe(200);
  return as(request, (await response.json()).token);
}

async function join(request: APIRequestContext, prefix: string) {
  const handle = `${prefix}${randomUUID().slice(0, 6).replace(/\W/g, "")}`;
  const response = await request.post("/api/v1/account", { data: { handle, password: "correct horse", displayName: `${prefix} Phone` } });
  expect(response.status()).toBe(201);
  const { token, user } = await response.json();
  expect(user).toEqual({ id: expect.any(Number), handle, displayName: `${prefix} Phone` });
  return { ...as(request, token), handle, id: user.id as number, token: token as string };
}

test("every route wants a member", async ({ request }) => {
  for (const path of [
    "feed", "popular", "search?q=degas", "works/x", "artists/x", "members/priya", "members/priya/posts",
    "members/priya/people", "members/priya/stats", "members/priya/lists/x", "lists", "watchlist", "notifications",
    "account", "sightings/1",
  ]) {
    expect((await request.get(`/api/v1/${path}`)).status(), path).toBe(401);
  }
});

test("a new member joins, is told what is wrong, and is signed in", async ({ request }) => {
  const ana = await join(request, "ana");
  expect((await ana.get("/session")).user.handle).toBe(ana.handle);
  const again = await request.post("/api/v1/account", { data: { handle: ana.handle, password: "correct horse" } });
  expect(again.status()).toBe(422);
  expect(await again.json()).toEqual({ error: "That handle is taken." });
  const short = await request.post("/api/v1/account", { data: { handle: "shortpw", password: "short" } });
  expect((await short.json()).error).toContain("at least 8 characters");

  // Somebody new follows nobody, and is shown people only once they have works in common.
  const feed = await ana.get("/feed");
  expect(feed).toEqual({ posts: [], suggested: [], unread: 0 });
});

test("following fills the feed; a like and a comment reach the other phone", async ({ request }) => {
  const [ana, ben] = [await join(request, "ana"), await join(request, "ben")];
  const work = await pickWork(request);
  const sighting = await ben.log({ workId: work.id, rating: 8, review: "Stood here for an hour.", tags: ["late light"] });

  expect((await ana.call("PUT", `/members/${ben.handle}/follow`)).body).toEqual({ on: true });
  expect((await ana.call("PUT", `/members/${ben.handle}/follow`)).body).toEqual({ on: true });
  const [post] = (await ana.get("/feed")).posts;
  expect(post).toEqual(
    expect.objectContaining({
      id: sighting.id, clientUuid: null, mine: false, liked: false, likes: 0, comments: 0, rating: 8,
      review: "Stood here for an hour.", tags: ["late-light"],
      member: { id: ben.id, handle: ben.handle, displayName: "ben Phone" },
      work: expect.objectContaining({ id: work.id, title: work.title }),
    }),
  );
  expect((await ana.get("/feed?reviews")).posts).toHaveLength(1);
  expect((await ana.get("/feed?offset=30")).posts).toEqual([]);

  // Sent twice, as a phone with bad signal does, a like is one like.
  for (let i = 0; i < 2; i++) expect((await ana.call("PUT", `/sightings/${sighting.id}/like`)).body).toEqual({ on: true });
  const answered = await ana.call("POST", `/sightings/${sighting.id}/comments`, { body: "  Which room?  " });
  expect(answered.body.sighting).toEqual(expect.objectContaining({ likes: 1, liked: true, comments: 1 }));
  expect(answered.body.comments).toEqual([expect.objectContaining({ body: "Which room?", mine: true, removed: false })]);
  expect((await ana.call("POST", `/sightings/${sighting.id}/comments`, { body: "   " })).status).toBe(422);

  expect((await ben.get("/feed")).unread).toBe(2);
  const { alerts } = await ben.get("/notifications");
  expect(alerts.map((alert: Json) => alert.body).join()).toContain(`@${ana.handle} commented`);
  expect(alerts.every((alert: Json) => alert.path === `/work/${post.work.slug}` && !alert.read)).toBe(true);
  expect((await ben.call("POST", "/notifications")).status).toBe(204);
  expect((await ben.get("/feed")).unread).toBe(0);

  expect((await ana.call("DELETE", `/sightings/${sighting.id}/like`)).body).toEqual({ on: false });
  expect((await ana.get(`/sightings/${sighting.id}`)).sighting.likes).toBe(0);
  expect((await ana.call("DELETE", `/members/${ben.handle}/follow`)).body).toEqual({ on: false });
  expect((await ana.get("/feed")).posts).toEqual([]);
});

test("a blocked member is gone both ways, and is not told", async ({ request }) => {
  const [ana, ben] = [await join(request, "ana"), await join(request, "ben")];
  const work = await pickWork(request);
  const sighting = await ben.log({ workId: work.id, review: "Mine." });
  const slug = sighting.work.slug;
  const list = (await ben.call("POST", "/lists", { title: "Ben's walls", workId: work.id })).body.list;
  await ana.call("PUT", `/members/${ben.handle}/follow`);

  expect((await ana.call("PUT", `/members/${ben.handle}/block`)).body).toEqual({ on: true });
  expect(await ana.get(`/members/${ben.handle}`)).toEqual(expect.objectContaining({ blocked: true, followed: false }));
  expect((await ana.get("/account")).blocked).toEqual([expect.objectContaining({ handle: ben.handle })]);
  expect((await ana.get("/feed")).posts).toEqual([]);
  expect((await ana.call("GET", `/sightings/${sighting.id}`)).status).toBe(404);
  expect((await ana.call("PUT", `/sightings/${sighting.id}/like`)).status).toBe(404);
  expect((await ana.call("POST", `/sightings/${sighting.id}/comments`, { body: "still here" })).status).toBe(404);
  const seen = await ana.get(`/works/${slug}`);
  expect([...seen.reviews, ...seen.recent].map((item: Json) => item.id)).not.toContain(sighting.id);
  expect(seen.lists.map((item: Json) => item.handle)).not.toContain(ben.handle);
  expect((await ana.get("/lists")).lists.map((item: Json) => `${item.handle}/${item.slug}`)).not.toContain(`${ben.handle}/${list.slug}`);

  // Ben's side: no word of a block, and following does nothing.
  expect(await ben.get(`/members/${ana.handle}`)).toEqual(expect.objectContaining({ blocked: false }));
  expect((await ben.call("PUT", `/members/${ana.handle}/follow`)).body).toEqual({ on: false });

  expect((await ana.call("DELETE", `/members/${ben.handle}/block`)).body).toEqual({ on: false });
  expect((await ana.call("GET", `/sightings/${sighting.id}`)).status).toBe(200);
  expect((await ana.call("PUT", `/members/${ana.handle}/block`)).status).toBe(422);
});

test("a private diary, a private sighting and a private list stay with their member", async ({ request }) => {
  const [ana, ben] = [await join(request, "ana"), await join(request, "ben")];
  const work = await pickWork(request);
  const hidden = await ben.log({ workId: work.id, review: "Only for me.", isPrivate: true });
  const list = (await ben.call("POST", "/lists", { title: "Kept to myself", isPublic: false, workId: work.id })).body.list;
  expect((await ana.call("GET", `/sightings/${hidden.id}`)).status).toBe(404);
  expect((await ana.call("GET", `/members/${ben.handle}/lists/${list.slug}`)).status).toBe(404);
  expect((await ben.get(`/members/${ben.handle}/lists/${list.slug}`)).works).toHaveLength(1);
  const profile = (await ana.get(`/members/${ben.handle}`)).profile;
  expect(profile).toEqual(expect.objectContaining({ sightings: 0, posts: [], lists: [] }));

  const saved = await ben.call("PATCH", "/account", { displayName: "Ben B", bio: "Secret bio", homeCity: "Oslo", isPrivate: true });
  expect(saved.body.profile).toEqual({ displayName: "Ben B", bio: "Secret bio", homeCity: "Oslo", isPrivate: true });
  const closed = await ana.get(`/members/${ben.handle}`);
  expect(closed).toEqual(expect.objectContaining({ private: true, profile: null }));
  expect(JSON.stringify(closed)).not.toMatch(/Secret|Ben B|Oslo/);
  for (const part of ["posts", "people", "stats", `lists/${list.slug}`]) {
    expect((await ana.call("GET", `/members/${ben.handle}/${part}`)).status, part).toBe(403);
    expect((await ben.call("GET", `/members/${ben.handle}/${part}`)).status, part).toBe(200);
  }
});

test("a work: want to see it, favourite it, list it", async ({ request }) => {
  const ana = await join(request, "ana");
  const work = await pickWork(request);
  const { slug } = (await ana.log({ workId: work.id, rating: 9 })).work;
  const other = (await ana.get("/search?q=portrait")).works.find((item: Json) => item.id !== work.id);

  const page = await ana.get(`/works/${slug}`);
  expect(page).toEqual(expect.objectContaining({ checked: true, watched: false, favourite: false, favouritesFull: false }));
  expect(page.mine).toEqual([expect.objectContaining({ rating: 9, mine: true, clientUuid: expect.any(String) })]);
  expect(page.rating.buckets).toHaveLength(10);
  expect(page.rating.buckets[8]).toBeGreaterThan(0);

  for (let i = 0; i < 2; i++) expect((await ana.call("PUT", `/works/${other.slug}/watch`)).body).toEqual({ on: true });
  expect((await ana.get("/watchlist")).works.map((item: Json) => item.slug)).toEqual([other.slug]);
  expect((await ana.call("DELETE", `/works/${other.slug}/watch`)).body).toEqual({ on: false });

  expect((await ana.call("PUT", `/works/${slug}/favourite`)).body).toEqual({ on: true });
  const unseen = await ana.call("PUT", `/works/${other.slug}/favourite`);
  expect(unseen).toEqual({ status: 409, body: { error: "You can only favourite a work you have logged." } });
  expect((await ana.get(`/members/${ana.handle}`)).profile.favourites).toEqual([expect.objectContaining({ slug, rating: 9 })]);

  const { list } = (await ana.call("POST", "/lists", { title: "Two of them", isRanked: true })).body;
  for (const id of [work.id, other.id, other.id]) {
    expect((await ana.call("PUT", `/lists/${list.id}/works/${id}`)).body).toEqual({ on: true });
  }
  const order = async () => (await ana.get(`/members/${ana.handle}/lists/${list.slug}`)).works.map((item: Json) => item.id);
  expect(await order()).toEqual([work.id, other.id]);
  expect((await ana.call("PATCH", `/lists/${list.id}/works/${other.id}`, { direction: "up" })).status).toBe(204);
  expect(await order()).toEqual([other.id, work.id]);
  await ana.call("DELETE", `/lists/${list.id}/works/${work.id}`);
  expect(await order()).toEqual([other.id]);

  // Another member can neither change it nor delete it.
  const ben = await join(request, "ben");
  expect((await ben.call("PUT", `/lists/${list.id}/works/${work.id}`)).status).toBe(404);
  await ben.call("DELETE", `/lists/${list.id}`);
  expect(await order()).toEqual([other.id]);
  expect((await ana.call("DELETE", `/lists/${list.id}`)).status).toBe(204);
  expect((await ana.get("/lists")).mine).toEqual([]);

  expect((await ana.call("PUT", "/works/no-such-work/watch")).status).toBe(404);
  expect((await ana.call("GET", "/works/no-such-work")).status).toBe(404);
});

test("search, an artist, what is popular and a member's numbers", async ({ request }) => {
  const ana = await join(request, "ana");
  const found = await ana.get("/search?q=degas");
  expect(found.works.length).toBeGreaterThan(0);
  const [artist] = found.artists;
  expect(artist.name).toContain("Degas");
  expect((await ana.get("/search?q=priya")).members.map((item: Json) => item.handle)).toContain("priya");
  expect(await ana.get("/search?q=a")).toEqual({ works: [], artists: [], members: [], lists: [] });

  const page = await ana.get(`/artists/${artist.slug}`);
  expect(page).toEqual(expect.objectContaining({ seen: 0, followed: false }));
  expect(page.works.length).toBe(Math.min(page.total, 200));
  expect((await ana.call("PUT", `/interests/artist/${artist.slug}`)).body).toEqual({ on: true });
  expect((await ana.get(`/members/${ana.handle}/people`)).interests).toEqual([{ kind: "artist", key: artist.slug, name: artist.name }]);
  expect((await ana.get("/feed")).posts.length).toBeGreaterThan(0);
  expect((await ana.call("PUT", "/interests/artist/nobody-at-all")).status).toBe(404);
  expect((await ana.call("PUT", "/interests/colour/red")).status).toBe(404);

  const popular = await ana.get("/popular");
  expect(popular.works.length).toBeGreaterThan(5);
  const stats = await ana.get("/members/priya/stats");
  expect(stats.works).toBeGreaterThan(0);
  expect(stats.buckets).toHaveLength(10);
  const first = await ana.get("/members/priya/posts");
  const second = await ana.get("/members/priya/posts?offset=30");
  expect(first.posts).toHaveLength(30);
  expect(second.posts.map((item: Json) => item.id)).not.toContain(first.posts[0].id);
  expect((await ana.get("/members/priya/people")).interests).toEqual([]);
});

test("the date, tags and privacy can be put right, and a sighting deleted with its photo", async ({ request }) => {
  const [ana, ben] = [await join(request, "ana"), await join(request, "ben")];
  const work = await pickWork(request);
  const { id } = await ana.log({ workId: work.id, rating: 7, review: "Stays." });
  const put = await request.put(`/api/v1/sightings/${id}/photo`, {
    headers: { ...ana.headers, "content-type": "image/png" },
    data: PHOTO.buffer,
  });
  const photo = (await put.json()).sighting.photo;

  const changed = (await ana.call("PATCH", `/sightings/${id}/details`, { seenOn: "2026-11-02", tags: ["Rain"], isPrivate: true })).body;
  expect(changed.sighting).toEqual(
    expect.objectContaining({ seenOn: "2026-11-02", tags: ["rain"], isPrivate: true, rating: 7, review: "Stays." }),
  );
  expect((await ana.call("PATCH", `/sightings/${id}/details`, { seenOn: "2026-02-31" })).status).toBe(422);
  expect((await ben.call("PATCH", `/sightings/${id}/details`, { isPrivate: false })).status).toBe(404);

  await ben.call("DELETE", `/sightings/${id}`);
  expect((await ana.call("GET", `/sightings/${id}`)).status).toBe(200);
  expect((await ana.call("DELETE", `/sightings/${id}`)).status).toBe(204);
  expect((await ana.call("GET", `/sightings/${id}`)).status).toBe(404);
  expect((await request.get(photo, { headers: ana.headers })).status()).toBe(404);
});

test("a report is filed, and nonsense is not", async ({ request }) => {
  const [ana, ben] = [await join(request, "ana"), await join(request, "ben")];
  const { id } = await ben.log({ workId: (await pickWork(request)).id, review: "Buy my prints" });
  expect((await ana.call("POST", "/reports", { type: "sighting", id, reason: "spam", note: "Selling." })).status).toBe(204);
  expect((await ana.call("POST", "/reports", { type: "user", id: ben.id, reason: "spam" })).status).toBe(204);
  expect((await ana.call("POST", "/reports", { type: "planet", id: 1, reason: "spam" })).status).toBe(422);
  expect((await ana.call("POST", "/reports", { type: "user", id: 1, reason: "because" })).status).toBe(422);
});

test("deleting the account takes the password, and then everything goes", async ({ request }) => {
  const ana = await join(request, "ana");
  const { id } = await ana.log({ workId: (await pickWork(request)).id, review: "Going." });
  expect(await ana.call("DELETE", "/account", { password: "wrong one" })).toEqual({
    status: 403,
    body: { error: "That password doesn't match." },
  });
  expect((await ana.call("DELETE", "/account", {})).status).toBe(422);
  expect((await ana.call("DELETE", "/account", { password: "correct horse" })).status).toBe(204);
  expect((await ana.call("GET", "/session")).status).toBe(401);
  const wren = await phone(request, "wren32");
  expect((await wren.call("GET", `/members/${ana.handle}`)).status).toBe(404);
  expect((await wren.call("GET", `/sightings/${id}`)).status).toBe(404);
});

import { clashes, FIELDS, type Entry, type ServerSighting, type Store, type Venue, type Work } from "./store.ts";

export type Reply = { status: number; body: unknown };

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** One request to /api/v1. Rejects when no answer came. */
export interface Api {
  send(method: Method, path: string, json?: unknown): Promise<Reply>;
  sendPhoto(path: string, file: string): Promise<Reply>;
}

/** The server cannot be reached, or what answered is not Verso. */
export class NoSignal extends Error {}
/** The session has ended. What waits keeps waiting. */
export class SignedOut extends Error {}

/** How a sync ended: everything went, some of it waits for the next one, no signal, or the session is over. */
export type Outcome = "done" | "later" | "no-signal" | "signed-out";

const PAGE = 200;

/**
 * Ask, and believe the answer only if it is Verso's. A museum's guest wifi
 * answers every address with a page of its own, often with status 200; taking
 * that for "stored" would lose a Sighting, and taking its 403 for "refused"
 * would blame one.
 */
async function ask<T>(request: Promise<Reply>, has: string): Promise<{ status: number; body: T & { error?: string } }> {
  const { status, body } = await request.catch((cause) => {
    throw new NoSignal("no answer", { cause });
  });
  const answer = body as Record<string, unknown> | null;
  const ok = status >= 200 && status < 300;
  if (!answer || typeof answer !== "object" || (ok ? answer[has] == null : typeof answer.error !== "string")) {
    throw new NoSignal(`not an answer from Verso (${status})`);
  }
  if (status === 401) throw new SignedOut(String(answer.error));
  return { status, body: body as T & { error?: string } };
}

/** Will never be accepted as it stands. Anything else that is not a success is worth another try. */
const refused = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429;

type One = { sighting: ServerSighting };

/**
 * Send what waits, then read the diary back. Every step is recorded as it
 * lands, so signal lost half way costs nothing but the rest. Safe to repeat at
 * any point: the server knows an upload by its Client UUID.
 */
export async function sync(
  store: Store,
  api: Api,
  userId: number,
  options: { pull?: boolean; removeFile?: (file: string) => void } = {},
): Promise<Outcome> {
  let later = false;
  try {
    for (const { key } of await store.toUpload(userId)) {
      const entry = await store.freeze(key);
      const { status, body } = await ask<One>(api.send("POST", "/sightings", upload(entry)), "sighting");
      if (status < 300) await store.absorb(userId, body.sighting, key);
      else if (refused(status)) await store.refuse(key, body.error!);
      else later = true;
    }

    for (const entry of await store.photosToSend(userId)) {
      const { status, body } = await ask<One>(
        api.sendPhoto(`/sightings/${entry.server_id}/photo`, entry.photo_file!),
        "sighting",
      );
      if (status < 300) {
        await store.photoSent(entry.key);
        await store.absorb(userId, body.sighting, entry.key);
      } else if (refused(status)) await store.refusePhoto(entry.key, body.error!);
      else later = true;
    }

    // Twice, because an edit sent before and never answered goes first, as it was.
    for (let round = 0; round < 2; round++) {
      for (const { key } of await store.toEdit(userId)) {
        const entry = await store.sending(key);
        const fields = FIELDS.filter((f) => entry[`sent_${f}`] !== entry[`base_${f}`] && !clashes(entry).includes(f));
        const edit = {
          base: Object.fromEntries(fields.map((f) => [f, entry[`base_${f}`]])),
          changes: Object.fromEntries(fields.map((f) => [f, entry[`sent_${f}`]])),
        };
        const { status, body } = await ask<One>(api.send("PATCH", `/sightings/${entry.server_id}`, edit), "sighting");
        if (status < 300 || (status === 409 && body.sighting)) await store.absorb(userId, body.sighting, key);
        else if (status === 404) await store.refuse(key, "This was deleted on the web. Your changes are still here.");
        else if (refused(status)) await store.refuse(key, body.error!);
        else later = true;
      }
    }

    if (options.pull) {
      const seen = new Set<number>();
      for (let offset = 0; ; offset += PAGE) {
        const { status, body } = await ask<{ sightings: ServerSighting[] }>(
          api.send("GET", `/sightings?limit=${PAGE}&offset=${offset}`),
          "sightings",
        );
        if (status >= 300) return "later";
        for (const sighting of body.sightings) {
          seen.add(sighting.id);
          await store.absorb(userId, sighting);
        }
        if (body.sightings.length < PAGE) break;
      }
      for (const file of await store.dropMissing(userId, seen)) options.removeFile?.(file);
    }
    return later ? "later" : "done";
  } catch (error) {
    if (error instanceof SignedOut) return "signed-out";
    if (error instanceof NoSignal) return "no-signal";
    throw error;
  }
}

/** What the upload says is fixed at its first attempt, so it reads `base_`, not what is on screen now. */
function upload(entry: Entry) {
  return {
    clientUuid: entry.key,
    ...(entry.work_id == null
      ? { missing: { title: entry.title, artist: entry.artist } }
      : { workId: entry.work_id }),
    venueId: entry.venue_id,
    seenOn: entry.seen_on,
    datePrecision: entry.date_precision,
    rating: entry.base_rating,
    review: entry.base_review,
    source: "capture",
  };
}

/** Refresh the museums, and the list of the one in use, for the next time there is no signal. */
export async function keepForLater(store: Store, api: Api, venueId: number | null): Promise<void> {
  const { status, body } = await ask<{ venues: Venue[] }>(api.send("GET", "/venues"), "venues");
  if (status >= 300 || !body.venues.length) return;
  await store.keepVenues(body.venues);
  const venue = body.venues.find((item) => item.id === venueId);
  if (venue) await keepVenue(store, api, venue);
}

export async function keepVenue(store: Store, api: Api, venue: Pick<Venue, "id" | "slug">): Promise<void> {
  const { status, body } = await ask<{ works: Work[] }>(
    api.send("GET", `/catalogue?venue=${encodeURIComponent(venue.slug)}&full`),
    "works",
  );
  if (status >= 300) return;
  await store.keepWorks(
    venue.id,
    body.works.map(({ id, title, artist, date, gallery, haystack }) => ({ id, title, artist, date, gallery, haystack })),
  );
}

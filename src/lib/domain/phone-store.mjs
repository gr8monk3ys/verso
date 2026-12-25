/**
 * What a phone writes, for /api/v1.
 *
 * A phone retries blind and may do so days later, when the same sighting has
 * been changed on the web. So a replay never writes, and an edit says what the
 * phone started from: a field somebody changed since is left alone and named,
 * and the member chooses.
 */
import { addMissingWork } from "./missing-works.mjs";
import { createSighting, updateSighting } from "./sighting-store.mjs";

/** The sighting this upload already made, if it did. */
export async function sightingByClientUuid(db, userId, clientUuid) {
  return db
    .prepare("SELECT * FROM sightings WHERE user_id = ? AND client_uuid = ?")
    .get(userId, clientUuid);
}

/**
 * Log one sighting from a phone, once. `missing` is a work typed off the label
 * instead of a `workId`; the work and the sighting are made together or not at all.
 *
 * @param {any} db
 * @param {any} input a sighting for createSighting, with a clientUuid
 * @returns {Promise<any | undefined>} undefined when there is no such work
 */
export async function logFromPhone(db, { missing, ...input }) {
  return db.transaction(async (tx) => {
    const existing = await sightingByClientUuid(tx, input.userId, input.clientUuid);
    if (existing) return existing;
    // The list on the phone can be older than the catalogue.
    const venue = await tx.prepare("SELECT id FROM venues WHERE id = ?").get(input.venueId ?? null);
    const venueId = venue?.id ?? null;
    const workId = missing
      ? (await addMissingWork(tx, { ...missing, userId: input.userId, venueId }))?.id
      : input.workId;
    return createSighting(tx, { ...input, workId, venueId });
  });
}

const EDITABLE = {
  rating: (value) => value ?? null,
  review: (value) => (value ?? "").trim() || null,
};

/**
 * Apply an edit made on a phone, all of it or none.
 *
 * @param {any} db
 * @param {number} id
 * @param {number} userId
 * @param {{base: Record<string, any>, changes: Record<string, any>}} edit
 *   `base` holds what the phone last had from the server for each changed field
 * @returns {Promise<{sighting: any, clashes: string[]} | undefined>} undefined when it is not theirs
 */
export async function editFromPhone(db, id, userId, { base, changes }) {
  return db.transaction(async (tx) => {
    const now = await tx
      .prepare("SELECT * FROM sightings WHERE id = ? AND user_id = ? FOR UPDATE")
      .get(id, userId);
    if (!now) return undefined;
    const clashes = Object.keys(EDITABLE).filter((field) => {
      if (changes[field] === undefined) return false;
      const same = (value) => EDITABLE[field](value) === now[field];
      return !same(base[field]) && !same(changes[field]);
    });
    if (clashes.length) return { sighting: now, clashes };
    return { sighting: await updateSighting(tx, id, userId, changes), clashes };
  });
}

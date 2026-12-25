import "server-only";
import { z } from "zod";
import type { User } from "@/lib/auth/session";
import { sightingSchema } from "@/lib/domain/sighting-form";
import type { SightingCard } from "@/lib/domain/sightings";
import { displayArtist, displayTitle } from "@/lib/format";
import { photoUrl } from "@/lib/media";

/**
 * The shapes /api/v1 speaks. Phones that never update keep reading these: add
 * a field, never rename, remove or tighten one (docs/adr/0004).
 */
export const userJson = (user: User) => ({
  id: user.id,
  handle: user.handle,
  displayName: user.display_name,
});

export const sightingJson = (card: SightingCard) => ({
  id: card.id,
  clientUuid: card.client_uuid,
  work: {
    id: card.work_id,
    slug: card.work_slug,
    title: displayTitle(card.work_title),
    artist: displayArtist(card.work_artist),
    date: card.work_date,
    image: card.work_image,
  },
  venue: card.venue_id == null ? null : { id: card.venue_id, name: card.venue_name ?? "" },
  seenOn: card.seen_on,
  datePrecision: card.date_precision,
  rating: card.rating,
  review: card.review,
  photo: photoUrl(card.photo_path),
  isPrivate: Boolean(card.is_private),
  encounter: card.encounter,
  createdAt: card.created_at,
  updatedAt: card.updated_at,
});

/** A Work in the catalogue, or one typed off the label because it is not in the phone's list. */
export const phoneSightingSchema = sightingSchema
  .extend({
    workId: z.number().int().positive().optional(),
    clientUuid: z.string().min(8).max(64),
    missing: z
      .object({ title: z.string().trim().min(1).max(300), artist: z.string().max(300).optional() })
      .optional(),
  })
  .refine((item) => (item.workId == null) !== (item.missing == null), "Say which work, once.");

const fields = z.object({
  rating: z.number().int().min(1).max(10).nullable().optional(),
  review: z.string().max(20000).nullable().optional(),
});

export const phoneEditSchema = z
  .object({ base: fields, changes: fields })
  .refine(
    ({ base, changes }) =>
      (Object.keys(changes) as (keyof typeof changes)[]).every((field) => base[field] !== undefined),
    "An edit says what each field was before.",
  );

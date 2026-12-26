import "server-only";
import { z } from "zod";
import type { User } from "@/lib/auth/session";
import { sightingSchema } from "@/lib/domain/sighting-form";
import { sightingById, type SightingCard } from "@/lib/domain/sightings";
import { REPORT_REASONS } from "@/lib/domain/moderation.mjs";
import { commentsFor, likedByUser } from "@/lib/domain/social";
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

type WorkRow = { slug: string | null; title: string | null; artist_display: string | null; image_url: string | null };

/** A Work in a list: enough to draw it and open it. */
export const workJson = (work: WorkRow & { id: number; date_display?: string | null }) => ({
  id: work.id,
  slug: work.slug,
  title: displayTitle(work.title ?? ""),
  artist: displayArtist(work.artist_display ?? ""),
  date: work.date_display ?? "",
  image: work.image_url,
});

export const memberJson = (person: { id: number; handle: string; display_name: string; bio?: string | null }) => ({
  id: person.id,
  handle: person.handle,
  displayName: person.display_name,
  bio: person.bio ?? "",
});

/** A Sighting as the feed, a work's reviews and its own page show it: whose it is, and what others did with it. */
export const postJson = (card: SightingCard, viewerId: number, liked: Set<number>) => ({
  ...sightingJson(card),
  // The phone's own key for a Sighting is between it and its member.
  clientUuid: card.user_id === viewerId ? card.client_uuid : null,
  member: { id: card.user_id, handle: card.handle, displayName: card.display_name },
  mine: card.user_id === viewerId,
  tags: card.tags ? card.tags.split(",") : [],
  likes: card.like_count,
  comments: card.comment_count,
  liked: liked.has(card.id),
});

export async function postsJson(cards: SightingCard[], viewerId: number) {
  const liked = await likedByUser(viewerId, cards.map((card) => card.id));
  return cards.map((card) => postJson(card, viewerId, liked));
}

/** A Sighting and its comments, as this member may see them. */
export async function sightingPage(id: number, viewerId: number) {
  const card = await sightingById(id, viewerId);
  if (!card) return undefined;
  const [sighting] = await postsJson([card], viewerId);
  return {
    sighting: sighting!,
    comments: (await commentsFor(id, viewerId)).map((comment) => ({
      id: comment.id,
      member: { id: comment.user_id, handle: comment.handle, displayName: comment.display_name },
      body: comment.body,
      mine: comment.user_id === viewerId,
      // Only its author is shown one that staff removed.
      removed: comment.removed_at != null,
      createdAt: comment.created_at,
    })),
  };
}

/** What a member may correct about their own Sighting while they have signal. */
export const phoneDetailsSchema = sightingSchema.pick({ seenOn: true, datePrecision: true, isPrivate: true }).extend({
  tags: z.array(z.string().max(60)).max(20).optional(),
});

export const phoneProfileSchema = z.object({
  displayName: z.string().max(200),
  bio: z.string().max(2000),
  homeCity: z.string().max(200),
  isPrivate: z.boolean(),
});

export const phoneListSchema = z.object({
  title: z.string().trim().min(1, "Give the list a name.").max(120),
  description: z.string().max(2000).optional(),
  isPublic: z.boolean().optional(),
  isRanked: z.boolean().optional(),
  workId: z.number().int().positive().optional(),
});

export const phoneReportSchema = z.object({
  type: z.enum(["sighting", "comment", "user", "work"]),
  id: z.number().int().positive(),
  reason: z.enum(REPORT_REASONS.map((reason) => reason.value) as [string, ...string[]]),
  note: z.string().max(2000).optional(),
});

export const phoneSignUpSchema = z.object({
  handle: z.string().max(100),
  displayName: z.string().max(200).optional(),
  email: z.string().max(320).optional(),
  password: z.string().max(1000),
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

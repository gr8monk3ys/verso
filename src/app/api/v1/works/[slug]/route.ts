import { currentStaff } from "@/lib/auth/staff";
import { db } from "@/lib/db";
import { artistsForWork } from "@/lib/domain/artists";
import { favouriteCount, isFavourite, MAX_FAVOURITES } from "@/lib/domain/favourites";
import { isWatched, listsFeaturingWork, listsForUser } from "@/lib/domain/lists";
import { missingWork } from "@/lib/domain/missing-works.mjs";
import { postsJson, workJson } from "@/lib/domain/phone-api";
import { popularReviews, recentSightingsForWork, sightingsForUser } from "@/lib/domain/sightings";
import { mergedWorkSlug, ratingSummary, relatedWorks, topTagsForWork, whereIsIt, workBySlug } from "@/lib/domain/works";
import { forMember, Refusal } from "@/lib/phone-route";

/** Everything a work's page shows. A work folded into another answers as the one that stays. */
export const GET = forMember<{ slug: string }>(async ({ user, params }) => {
  const kept = await mergedWorkSlug(params.slug);
  const work = (await workBySlug(params.slug)) ?? (kept ? await workBySlug(kept) : undefined);
  if (!work) throw new Refusal(404, "There is no such work.");
  // One staff have not checked is only for the member who added it, as on the web.
  const unchecked = await missingWork(await db(), work.id);
  if (unchecked && unchecked.user_id !== user.id && !(await currentStaff())) {
    throw new Refusal(404, "There is no such work.");
  }

  const display = await whereIsIt(work.id);
  const summary = await ratingSummary(work.id);
  const favourite = await isFavourite(user.id, work.id);
  const venue = display
    ? { id: display.venue_id, slug: display.venue_slug, name: display.venue_name }
    : work.home_venue_id && work.venue_name && work.venue_slug
      ? { id: work.home_venue_id, slug: work.venue_slug, name: work.venue_name }
      : null;
  return {
    work: { ...workJson(work), medium: work.medium },
    checked: !unchecked,
    artists: (await artistsForWork(work.id)).map((artist) => ({ slug: artist.slug, name: artist.display_name })),
    venue: venue && { ...venue, onView: Boolean(display), room: display?.location_label ?? null },
    rating: {
      average: summary.average,
      count: summary.count,
      buckets: summary.distribution.map((bucket) => bucket.count),
    },
    reviews: await postsJson(await popularReviews(work.id, 12, user.id), user.id),
    recent: await postsJson(await recentSightingsForWork(work.id, 8, user.id), user.id),
    mine: await postsJson(await sightingsForUser(user.id, { workId: work.id, viewerId: user.id }), user.id),
    tags: (await topTagsForWork(work.id)).map((row) => row.tag),
    related: (await relatedWorks(work, 6)).map(workJson),
    lists: (await listsFeaturingWork(work.id, user.id)).map((list) => ({
      slug: list.slug,
      title: list.title,
      handle: list.handle,
      works: list.item_count,
    })),
    myLists: (await listsForUser(user.id, user.id)).map((list) => ({ id: list.id, title: list.title })),
    watched: await isWatched(user.id, work.id),
    favourite,
    favouritesFull: !favourite && (await favouriteCount(user.id)) >= MAX_FAVOURITES,
  };
});

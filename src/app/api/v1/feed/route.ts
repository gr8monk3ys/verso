import { memberJson, postsJson } from "@/lib/domain/phone-api";
import { feedForUser, recordEventOncePerWindow, suggestedUsers, unreadNotificationCount } from "@/lib/domain/social";
import { forMember, offsetOf, PAGE } from "@/lib/phone-route";

/** What the people, artists, venues and tags this member follows have logged. `?reviews` keeps reviews only. */
export const GET = forMember(async ({ user, request }) => {
  const offset = offsetOf(request);
  const reviewsOnly = new URL(request.url).searchParams.has("reviews");
  // Opening the feed on a phone is opening the feed (§13).
  if (!offset) await recordEventOncePerWindow(user.id, "feed_open");
  const cards = await feedForUser(user.id, { limit: PAGE, offset, reviewsOnly });
  const suggested = !offset && !reviewsOnly && cards.length < 5 ? await suggestedUsers(user.id, 5) : [];
  return {
    posts: await postsJson(cards, user.id),
    suggested: suggested.map((person) => ({ ...memberJson(person), overlap: person.overlap })),
    unread: await unreadNotificationCount(user.id),
  };
});

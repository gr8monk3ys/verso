import { db } from "@/lib/db";
import { favouritesForUser } from "@/lib/domain/favourites";
import { listsForUser } from "@/lib/domain/lists";
import { hasBlocked } from "@/lib/domain/moderation.mjs";
import { memberJson, postsJson, workJson } from "@/lib/domain/phone-api";
import { sightingsForUser } from "@/lib/domain/sightings";
import { followCounts, isFollowing } from "@/lib/domain/social";
import { profileStats } from "@/lib/domain/stats";
import { forMember, memberAt, PAGE } from "@/lib/phone-route";

/** A member's profile and the newest of their diary. A private one is a name and nothing else. */
export const GET = forMember<{ handle: string }>(async ({ user, params }) => {
  const member = await memberAt(params.handle);
  const mine = member.id === user.id;
  const blocked = await hasBlocked(await db(), user.id, member.id);
  if (member.is_private && !mine) {
    return {
      member: memberJson({ ...member, display_name: member.handle, bio: "" }),
      mine,
      private: true,
      blocked,
      followed: false,
      profile: null,
    };
  }
  const stats = await profileStats(member.id, user.id);
  const counts = await followCounts(member.id);
  return {
    member: memberJson(member),
    mine,
    private: false,
    blocked,
    followed: await isFollowing(user.id, member.id),
    profile: {
      homeCity: member.home_city,
      works: stats.totals.works,
      sightings: stats.totals.sightings,
      days: stats.totals.days,
      reviews: stats.totals.reviewed ?? 0,
      following: counts.following,
      followers: counts.followers,
      favourites: (await favouritesForUser(member.id, user.id)).map((work) => ({
        ...workJson({ ...work, id: work.work_id }),
        rating: work.rating,
      })),
      artists: stats.topArtists.map((artist) => ({ slug: artist.slug, name: artist.display_name, sightings: artist.n })),
      lists: (await listsForUser(member.id, user.id)).map((list) => ({
        slug: list.slug,
        title: list.title,
        handle: member.handle,
        works: list.item_count,
      })),
      posts: await postsJson(await sightingsForUser(member.id, { limit: PAGE, viewerId: user.id }), user.id),
    },
  };
});

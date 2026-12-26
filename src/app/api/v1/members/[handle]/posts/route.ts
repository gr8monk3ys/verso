import { postsJson } from "@/lib/domain/phone-api";
import { sightingsForUser } from "@/lib/domain/sightings";
import { forMember, offsetOf, openMemberAt, PAGE } from "@/lib/phone-route";

/** The rest of a member's diary, a page at a time. */
export const GET = forMember<{ handle: string }>(async ({ user, request, params }) => {
  const member = await openMemberAt(params.handle, user.id);
  const cards = await sightingsForUser(member.id, { limit: PAGE, offset: offsetOf(request), viewerId: user.id });
  return { posts: await postsJson(cards, user.id) };
});

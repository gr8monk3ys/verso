import { memberJson } from "@/lib/domain/phone-api";
import { followers, following, interestsOf } from "@/lib/domain/social";
import { forMember, openMemberAt } from "@/lib/phone-route";

/** Who a member follows and who follows them. What else they follow is shown to them alone. */
export const GET = forMember<{ handle: string }>(async ({ user, params }) => {
  const member = await openMemberAt(params.handle, user.id);
  const mine = await following(user.id);
  const ids = new Set(mine.map((person) => person.id));
  const json = (people: typeof mine) => people.map((person) => ({ ...memberJson(person), followed: ids.has(person.id) }));
  return {
    following: json(member.id === user.id ? mine : await following(member.id)),
    followers: json(await followers(member.id)),
    interests: member.id === user.id ? await interestsOf(user.id) : [],
  };
});

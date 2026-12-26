import type { User } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { block, unblock } from "@/lib/domain/moderation.mjs";
import { follow, isFollowing, unfollow } from "@/lib/domain/social";
import { forMember, memberAt, Refusal, within } from "@/lib/phone-route";
import { countWrite } from "@/lib/write-limits";

type Params = { handle: string; mark: string };

/** `follow` or `block`, set to what the phone shows. Sent twice, it is the same. */
async function set(user: User, { handle, mark }: Params, on: boolean) {
  const member = await memberAt(handle);
  if (member.id === user.id) throw new Refusal(422, "That is you.");
  if (mark === "follow") {
    within(await countWrite("follow", user.id));
    await (on ? follow : unfollow)(user.id, member.id);
    // Across a block nothing happens, and the answer says only how things stand.
    return { on: await isFollowing(user.id, member.id) };
  }
  if (mark === "block") {
    await (on ? block : unblock)(await db(), user.id, member.id);
    return { on };
  }
  throw new Refusal(404, "Not found.");
}

export const PUT = forMember<Params>(({ user, params }) => set(user, params, true));
export const DELETE = forMember<Params>(({ user, params }) => set(user, params, false));

import type { User } from "@/lib/auth/session";
import { likedByUser, toggleLike } from "@/lib/domain/social";
import { forMember, idOf, Refusal, within } from "@/lib/phone-route";
import { countWrite } from "@/lib/write-limits";

/** Set to what the phone shows. Sent twice, it is the same. */
async function set(user: User, id: number, on: boolean) {
  within(await countWrite("like", user.id));
  if ((await likedByUser(user.id, [id])).has(id) !== on && (await toggleLike(user.id, id)) !== on) {
    throw new Refusal(404, "There is no such sighting.");
  }
  return { on };
}

export const PUT = forMember<{ id: string }>(({ user, params }) => set(user, idOf(params.id), true));
export const DELETE = forMember<{ id: string }>(({ user, params }) => set(user, idOf(params.id), false));

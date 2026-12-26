import type { User } from "@/lib/auth/session";
import { addFavouriteWork, MAX_FAVOURITES, removeFavouriteWork } from "@/lib/domain/favourites";
import { isWatched, toggleWatch } from "@/lib/domain/lists";
import { workBySlug } from "@/lib/domain/works";
import { forMember, Refusal } from "@/lib/phone-route";

type Params = { slug: string; mark: string };

/** `watch` (want to see) or `favourite`, set to what the phone shows. Sent twice, it is the same. */
async function set(user: User, { slug, mark }: Params, on: boolean) {
  const work = await workBySlug(slug);
  if (!work || (mark !== "watch" && mark !== "favourite")) throw new Refusal(404, "There is no such work.");
  if (mark === "watch") {
    if ((await isWatched(user.id, work.id)) !== on && (await toggleWatch(user.id, work.id)) !== on) {
      throw new Refusal(404, "There is no such work.");
    }
    return { on };
  }
  if (!on) await removeFavouriteWork(user.id, work.id);
  else {
    const result = await addFavouriteWork(user.id, work.id);
    if (!result.ok) {
      throw new Refusal(
        409,
        result.reason === "full"
          ? `You have ${MAX_FAVOURITES} favourites. Remove one first.`
          : "You can only favourite a work you have logged.",
      );
    }
  }
  return { on };
}

export const PUT = forMember<Params>(({ user, params }) => set(user, params, true));
export const DELETE = forMember<Params>(({ user, params }) => set(user, params, false));

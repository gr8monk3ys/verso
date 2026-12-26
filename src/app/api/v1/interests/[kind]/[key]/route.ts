import type { User } from "@/lib/auth/session";
import { isInterested, toggleInterest, type Interest } from "@/lib/domain/social";
import { forMember, Refusal, within } from "@/lib/phone-route";
import { countWrite } from "@/lib/write-limits";

type Params = { kind: string; key: string };

/** Follow an artist, a venue or a tag, or stop. Counts with following people, as on the web. */
async function set(user: User, { kind, key }: Params, on: boolean) {
  within(await countWrite("follow", user.id));
  if (!["artist", "venue", "tag"].includes(kind)) throw new Refusal(404, "Not found.");
  if ((await isInterested(user.id, kind as Interest["kind"], key)) !== on) {
    if ((await toggleInterest(user.id, kind, key)) !== on) throw new Refusal(404, "Not found.");
  }
  return { on };
}

export const PUT = forMember<Params>(({ user, params }) => set(user, params, true));
export const DELETE = forMember<Params>(({ user, params }) => set(user, params, false));

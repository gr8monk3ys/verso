import { toggleInterestAction } from "@/app/actions";
import type { Interest } from "@/lib/domain/social";

/** Follow or stop following an artist, venue or tag; `next` is the page to come back to. */
export function FollowInterest({
  kind,
  id,
  followed,
  next,
}: {
  kind: Interest["kind"];
  id: string;
  followed: boolean;
  next: string;
}) {
  return (
    <form action={toggleInterestAction}>
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="key" value={id} />
      <input type="hidden" name="next" value={next} />
      <button className={followed ? "btn btn-ghost" : "btn btn-primary"}>
        {followed ? "Following" : "Follow"}
      </button>
    </form>
  );
}

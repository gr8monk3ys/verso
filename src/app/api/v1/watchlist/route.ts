import { watchlistFor } from "@/lib/domain/lists";
import { workJson } from "@/lib/domain/phone-api";
import { forMember } from "@/lib/phone-route";

/** What the member wants to see, with what is on view now first. */
export const GET = forMember(async ({ user }) => ({
  works: (await watchlistFor(user.id)).map((row) => ({
    ...workJson({ ...row, id: row.work_id }),
    onView: row.on_view ? [row.venue_name, row.venue_city].filter(Boolean).join(", ") : null,
  })),
}));

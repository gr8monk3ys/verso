import { listBySlug, listItems } from "@/lib/domain/lists";
import { workJson } from "@/lib/domain/phone-api";
import { forMember, openMemberAt, Refusal } from "@/lib/phone-route";

/** One list. A private one exists for its owner alone. */
export const GET = forMember<{ handle: string; slug: string }>(async ({ user, params }) => {
  const member = await openMemberAt(params.handle, user.id);
  const mine = member.id === user.id;
  const list = await listBySlug(member.id, params.slug);
  if (!list || (!list.is_public && !mine)) throw new Refusal(404, "There is no such list.");
  return {
    list: {
      id: list.id,
      slug: list.slug,
      title: list.title,
      description: list.description,
      isPublic: Boolean(list.is_public),
      isRanked: Boolean(list.is_ranked),
      handle: member.handle,
    },
    mine,
    works: (await listItems(list.id, mine))
      .filter((item) => item.work_id != null)
      .map((item) => ({ ...workJson({ ...item, id: item.work_id! }), note: item.note })),
  };
});

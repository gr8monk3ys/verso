import { addToList, createList, listsForUser, publicLists } from "@/lib/domain/lists";
import { phoneListSchema } from "@/lib/domain/phone-api";
import { bodyOf, forMember, offsetOf, PAGE, within } from "@/lib/phone-route";
import { countWrite } from "@/lib/write-limits";

/** Everybody's public lists, newest edits first, and this member's own on the first page. */
export const GET = forMember(async ({ user, request }) => {
  const offset = offsetOf(request);
  const mine = offset ? [] : await listsForUser(user.id, user.id);
  return {
    mine: mine.map((list) => ({
      slug: list.slug,
      title: list.title,
      handle: user.handle,
      works: list.item_count,
      isPublic: Boolean(list.is_public),
    })),
    lists: (await publicLists(user.id, PAGE, offset)).map((list) => ({
      slug: list.slug,
      title: list.title,
      handle: list.handle,
      works: list.item_count,
    })),
  };
});

export const POST = forMember(async ({ user, request }) => {
  const { workId, ...input } = await bodyOf(request, phoneListSchema);
  within(await countWrite("list", user.id));
  const list = await createList({ ...input, userId: user.id });
  if (workId) await addToList(list.id, user.id, workId);
  return { list: { id: list.id, slug: list.slug, title: list.title, handle: user.handle } };
});

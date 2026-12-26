import type { User } from "@/lib/auth/session";
import { addToList, listItems, listsForUser, moveListItem, removeFromList } from "@/lib/domain/lists";
import { z } from "zod";
import { bodyOf, forMember, idOf, Refusal } from "@/lib/phone-route";

type Params = { id: string; workId: string };

/** The member's own list and where the work sits in it, if it does. */
async function place(user: User, params: Params) {
  const listId = idOf(params.id);
  const workId = idOf(params.workId);
  if (!(await listsForUser(user.id, user.id)).some((list) => list.id === listId)) {
    throw new Refusal(404, "There is no such list.");
  }
  const item = async () => (await listItems(listId, true)).find((row) => row.work_id === workId);
  return { listId, workId, item };
}

export const PUT = forMember<Params>(async ({ user, params }) => {
  const { listId, workId, item } = await place(user, params);
  await addToList(listId, user.id, workId);
  if (!(await item())) throw new Refusal(404, "There is no such work.");
  return { on: true };
});

export const DELETE = forMember<Params>(async ({ user, params }) => {
  const { listId, item } = await place(user, params);
  const found = await item();
  if (found) await removeFromList(listId, user.id, found.id);
  return { on: false };
});

/** Moves the work one place up or down. */
export const PATCH = forMember<Params>(async ({ user, request, params }) => {
  const { direction } = await bodyOf(request, z.object({ direction: z.enum(["up", "down"]) }));
  const { listId, item } = await place(user, params);
  const found = await item();
  if (!found) throw new Refusal(404, "That work is not in the list.");
  await moveListItem(listId, user.id, found.id, direction);
});

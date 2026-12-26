import { deleteList } from "@/lib/domain/lists";
import { forMember, idOf } from "@/lib/phone-route";

/** Deletes the member's own list; anybody else's is left alone. */
export const DELETE = forMember<{ id: string }>(({ user, params }) => deleteList(idOf(params.id), user.id));

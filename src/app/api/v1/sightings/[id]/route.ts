import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { phoneEditSchema, sightingJson, sightingPage } from "@/lib/domain/phone-api";
import { editFromPhone } from "@/lib/domain/phone-store.mjs";
import { deleteSighting, sightingById } from "@/lib/domain/sightings";
import { forMember, idOf, Refusal } from "@/lib/phone-route";

/** One Sighting as this member may see it, with its comments. */
export const GET = forMember<{ id: string }>(async ({ user, params }) => {
  const page = await sightingPage(idOf(params.id), user.id);
  if (!page) throw new Refusal(404, "There is no such sighting.");
  return page;
});

/** Deletes the member's own Sighting and its photo. One already gone is not an error. */
export const DELETE = forMember<{ id: string }>(({ user, params }) => deleteSighting(idOf(params.id), user.id));

/**
 * Change a rating or a review from a phone. 409 when one of them was also
 * changed somewhere else since: nothing is applied, `clashes` names the fields
 * and `sighting` is what is stored.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });

  const parsed = phoneEditSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Those details didn't validate." }, { status: 422 });
  }

  const id = Number((await params).id);
  const result = Number.isSafeInteger(id) ? await editFromPhone(await db(), id, user.id, parsed.data) : undefined;
  if (!result) return NextResponse.json({ error: "There is no such sighting." }, { status: 404 });
  const sighting = sightingJson((await sightingById(id, user.id))!);
  return result.clashes.length
    ? NextResponse.json({ error: "Changed somewhere else too.", clashes: result.clashes, sighting }, { status: 409 })
    : NextResponse.json({ sighting });
}

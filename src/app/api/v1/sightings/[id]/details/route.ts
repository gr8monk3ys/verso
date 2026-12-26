import { phoneDetailsSchema, sightingPage } from "@/lib/domain/phone-api";
import { updateSighting } from "@/lib/domain/sightings";
import { bodyOf, forMember, idOf, Refusal } from "@/lib/phone-route";

/**
 * Change the date, the tags or who may see a Sighting. Needs signal, unlike
 * the rating and the review: only the fields sent are changed.
 */
export const PATCH = forMember<{ id: string }>(async ({ user, request, params }) => {
  const id = idOf(params.id);
  const patch = await bodyOf(request, phoneDetailsSchema);
  if (!(await updateSighting(id, user.id, patch))) throw new Refusal(404, "There is no such sighting.");
  return (await sightingPage(id, user.id))!;
});

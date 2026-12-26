import { z } from "zod";
import { addComment } from "@/lib/domain/social";
import { sightingById } from "@/lib/domain/sightings";
import { bodyOf, forMember, idOf, Refusal, within } from "@/lib/phone-route";
import { countWrite } from "@/lib/write-limits";
import { sightingPage } from "@/lib/domain/phone-api";

const schema = z.object({ body: z.string().trim().min(1, "Write something first.").max(2000) });

/** Adds a comment and answers with the sighting as it now stands. */
export const POST = forMember<{ id: string }>(async ({ user, request, params }) => {
  const id = idOf(params.id);
  const { body } = await bodyOf(request, schema);
  if (!(await sightingById(id, user.id))) throw new Refusal(404, "There is no such sighting.");
  within(await countWrite("comment", user.id));
  await addComment(user.id, id, body);
  return (await sightingPage(id, user.id))!;
});

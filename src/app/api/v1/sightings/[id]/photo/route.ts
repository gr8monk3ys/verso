import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth/session";
import { get, run } from "@/lib/db";
import { sightingJson } from "@/lib/domain/phone-api";
import { sightingById } from "@/lib/domain/sightings";
import { deleteMedia, saveSightingPhoto } from "@/lib/media";

/**
 * Give a sighting its photo: the image is the body. Kept only if the sighting
 * has none, so sending it twice stores it once, and a photo added on the web
 * in the meantime stays.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });

  const id = Number((await params).id);
  const owned = Number.isSafeInteger(id)
    ? await get<{ photo_path: string | null }>("SELECT photo_path FROM sightings WHERE id = ? AND user_id = ?", id, user.id)
    : undefined;
  if (!owned) return NextResponse.json({ error: "There is no such sighting." }, { status: 404 });

  if (!owned.photo_path) {
    const photo = await saveSightingPhoto(new File([await request.arrayBuffer()], "photo"));
    if (!photo || "error" in photo) {
      return NextResponse.json({ error: photo?.error ?? "There was no photo in that." }, { status: 422 });
    }
    const { changes } = await run(
      "UPDATE sightings SET photo_path = ? WHERE id = ? AND user_id = ? AND photo_path IS NULL",
      photo.path,
      id,
      user.id,
    );
    if (!changes) await deleteMedia(photo.path);
  }
  const card = await sightingById(id, user.id);
  if (!card) return NextResponse.json({ error: "There is no such sighting." }, { status: 404 });
  return NextResponse.json({ sighting: sightingJson(card) });
}

import { readMedia } from "@/lib/media";
import { photoViewer } from "@/lib/domain/sightings";
import { currentUser } from "@/lib/auth/session";
import { isBlockedEitherWay } from "@/lib/domain/moderation.mjs";
import { db } from "@/lib/db";

/**
 * Serve a user's sighting photograph.
 *
 * Authorisation is the reason this route exists rather than serving from
 * public/. A photograph inherits the visibility of the sighting that owns it:
 *
 *   - nothing points at the file → 404 for everyone, which is what makes
 *     deleting a sighting actually delete the photograph
 *   - the sighting or its owner is private → owner only
 *   - blocked either way → 404, matching what the feed already does
 *   - otherwise → anyone, checked again on every request
 *
 * Filenames are random UUIDs, but a random filename is a secret that only has to
 * leak once, so unguessability is not
 * the control. Traversal is handled in readMedia by resolution, not a blocklist.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path: segments } = await params;
  const relative = segments.join("/");

  const owner = await photoViewer(relative);
  if (!owner) return new Response("not found", { status: 404 });

  const viewer = await currentUser();
  const isOwner = viewer?.id === owner.ownerId;

  if (owner.isPrivate && !isOwner) {
    return new Response("not found", { status: 404 });
  }
  if (viewer && !isOwner && (await isBlockedEitherWay(await db(), viewer.id, owner.ownerId))) {
    return new Response("not found", { status: 404 });
  }

  const media = await readMedia(relative);
  if (!media) return new Response("not found", { status: 404 });

  return new Response(new Uint8Array(media.bytes), {
    headers: {
      "content-type": media.mime,
      "content-length": String(media.bytes.length),
      // Never "public": a shared cache in front of this route (Vercel has one)
      // would skip every check above and go on serving a photo that has since
      // been deleted, made private or blocked. A browser may keep its own copy
      // for a few minutes.
      "cache-control": owner.isPrivate ? "private, no-store" : "private, max-age=300",
      // Never let a stored file be interpreted as anything but an image.
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
    },
  });
}

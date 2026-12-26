import { artistBySlug, artistProgress, artistRatingSummary, worksByArtist } from "@/lib/domain/artists";
import { workJson } from "@/lib/domain/phone-api";
import { isInterested } from "@/lib/domain/social";
import { forMember, Refusal } from "@/lib/phone-route";

/** An artist, how far through them this member is, and their works, most-logged first. */
export const GET = forMember<{ slug: string }>(async ({ user, params }) => {
  const artist = await artistBySlug(params.slug);
  if (!artist) throw new Refusal(404, "There is no such artist.");
  const { seen, total } = await artistProgress(artist.id, user.id);
  return {
    artist: { slug: artist.slug, name: artist.display_name, born: artist.birth_year, died: artist.death_year },
    seen,
    total,
    average: (await artistRatingSummary(artist.id)).average,
    followed: await isInterested(user.id, "artist", artist.slug),
    works: (await worksByArtist(artist.id, user.id)).map((work) => ({
      ...workJson(work),
      myRating: work.viewer_rating,
      onView: work.location_label,
    })),
  };
});

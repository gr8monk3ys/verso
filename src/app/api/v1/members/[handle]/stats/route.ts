import { displayArtist, displayTitle } from "@/lib/format";
import { profileStats } from "@/lib/domain/stats";
import { forMember, openMemberAt } from "@/lib/phone-route";

/** The numbers on a member's stats page. */
export const GET = forMember<{ handle: string }>(async ({ user, params }) => {
  const member = await openMemberAt(params.handle, user.id);
  const stats = await profileStats(member.id, user.id);
  const rated = new Map(stats.ratingHistogram.map((row) => [row.rating, row.n]));
  return {
    works: stats.totals.works,
    sightings: stats.totals.sightings,
    days: stats.totals.days,
    venues: stats.totals.venues,
    average: stats.totals.avg_rating,
    buckets: Array.from({ length: 10 }, (_, index) => rated.get(index + 1) ?? 0),
    months: stats.byMonth.map((row) => ({ month: row.month, sightings: row.n })).reverse(),
    artists: stats.topArtists.map((row) => ({ slug: row.slug, name: row.display_name, sightings: row.n })),
    places: stats.venues.map((row) => ({ name: row.name, sightings: row.n })),
    revisited: stats.mostRevisited.map((row) => ({
      slug: row.slug,
      title: displayTitle(row.title),
      artist: displayArtist(row.artist_display),
      times: row.n,
    })),
    tags: stats.topTags.map((row) => row.tag),
  };
});

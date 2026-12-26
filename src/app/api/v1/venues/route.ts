import { NextResponse } from "next/server";
import { activeVenues } from "@/lib/domain/venues";

/** Every venue with works to log, most works first. */
export async function GET() {
  const venues = await activeVenues();
  return NextResponse.json({
    venues: venues.map((venue) => ({
      id: venue.id,
      slug: venue.slug,
      name: venue.name,
      city: venue.city,
      country: venue.country,
      works: venue.works_here,
    })),
  });
}

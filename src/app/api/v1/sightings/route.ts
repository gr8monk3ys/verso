import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { phoneSightingSchema, sightingJson } from "@/lib/domain/phone-api";
import { logFromPhone, sightingByClientUuid } from "@/lib/domain/phone-store.mjs";
import { sightingById, sightingsForUser } from "@/lib/domain/sightings";
import { checkRateLimit } from "@/lib/rate-limit.mjs";

const PAGE = 200;

/** The member's own diary, newest first. A page shorter than `limit` is the last. */
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const whole = (name: string, fallback: number) => {
    const value = Number(params.get(name) ?? fallback);
    return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
  };
  const cards = await sightingsForUser(user.id, {
    limit: Math.min(whole("limit", PAGE), PAGE),
    offset: whole("offset", 0),
    viewerId: user.id,
  });
  return NextResponse.json({ sightings: cards.map(sightingJson) }, { headers: { "cache-control": "no-store" } });
}

/**
 * Log one sighting. Sending it again returns the same one, as it is now. A 4xx
 * other than 401 and 429 means it will never be accepted as it stands.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "not signed in" }, { status: 401 });

  const parsed = phoneSightingSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Those details didn't validate." }, { status: 422 });
  }

  const store = await db();
  if (parsed.data.missing && !(await sightingByClientUuid(store, user.id, parsed.data.clientUuid))) {
    // The same count the web's "Not in the catalogue?" form keeps.
    const limit = await checkRateLimit(store, `work-request:${user.id}`, { max: 30 });
    if (!limit.ok) return NextResponse.json({ error: limit.error }, { status: 429 });
  }

  const sighting = await logFromPhone(store, { ...parsed.data, userId: user.id });
  if (!sighting) return NextResponse.json({ error: "There is no such work." }, { status: 422 });
  return NextResponse.json({ sighting: sightingJson((await sightingById(sighting.id, user.id))!) });
}

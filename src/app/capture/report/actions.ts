"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { isRealTime } from "@/lib/domain/dates.mjs";
import { addMissingWork, similarWorks } from "@/lib/domain/missing-works.mjs";
import { createSighting } from "@/lib/domain/sightings";
import { checkRateLimit } from "@/lib/rate-limit.mjs";

const FIELDS = ["title", "artist", "date", "venue_id", "location", "seen_on", "note"] as const;

export async function addMissingWorkAction(formData: FormData) {
  const user = await requireUser("/capture/report");

  const typed = Object.fromEntries(
    FIELDS.map((name) => [name, String(formData.get(name) ?? "").trim().slice(0, 1000)]),
  ) as Record<(typeof FIELDS)[number], string>;
  const back = (extra: Record<string, string>) =>
    redirect(`/capture/report?${new URLSearchParams({ ...typed, ...extra })}`);
  if (!typed.title) redirect("/capture/report");

  const store = await db();
  if (!formData.has("sure") && (await similarWorks(store, typed)).length) back({ check: "1" });

  const limit = await checkRateLimit(store, `work-request:${user.id}`, { max: 30 });
  if (!limit.ok) back({ check: "1", full: "1" });

  const venueId = Number(typed.venue_id) || null;
  const work = await addMissingWork(store, {
    userId: user.id,
    title: typed.title,
    artist: typed.artist,
    date: typed.date,
    venueId,
    location: typed.location,
    note: typed.note,
  });
  if (!work) redirect("/capture/report");

  const seenOn = /^\d{4}-\d{2}-\d{2}$/.test(typed.seen_on) && isRealTime(typed.seen_on) ? typed.seen_on : null;
  const sighting = await createSighting({ userId: user.id, workId: work.id, venueId, seenOn, source: "capture" });
  redirect(sighting ? `/sighting/${sighting.id}` : `/work/${work.slug}`);
}

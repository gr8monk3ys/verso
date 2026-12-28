import type { MetadataRoute } from "next";
import { baseUrl } from "@/lib/base-url";
import { all } from "@/lib/db";
import { UNLISTED } from "@/lib/domain/sighting-store.mjs";

export const dynamic = "force-dynamic";

/**
 * Work pages are the acquisition surface.
 *
 * Letterboxd's organic growth runs substantially through film pages ranking for
 * the film's name. The equivalent here is a page per work carrying a peer
 * review corpus that exists nowhere else — but only if a crawler can reach it.
 *
 * An address and, for works, a date: search engines ignore priority and change
 * frequency, and those were most of a file that a hosted function may not send
 * past 4.5 MB.
 * shortcut: one file, with room for about 30,000 works; past that, split it with generateSitemaps and an index
 */
const LIMIT = 30_000;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = baseUrl();

  const staticPages: MetadataRoute.Sitemap = [
    { url: `${origin}/` },
    { url: `${origin}/popular` },
    { url: `${origin}/artists` },
    { url: `${origin}/lists` },
    { url: `${origin}/exhibitions` },
    { url: `${origin}/search` },
    { url: `${origin}/terms` },
    { url: `${origin}/privacy` },
    { url: `${origin}/support` },
  ];

  const works = (await all<{ slug: string; updated_at: string }>(
    `SELECT w.slug, w.updated_at FROM works w
      WHERE NOT ${UNLISTED("w.id")}
      ORDER BY w.fame DESC, w.id
      LIMIT ?`,
    LIMIT,
  )).map((work) => ({
    url: `${origin}/work/${work.slug}`,
    lastModified: work.updated_at.slice(0, 10),
  }));

  // The film-page argument applies at least as strongly one level up: a person
  // searching an artist's name is the likeliest visitor this site can win, and
  // every artist page aggregates works and reviews nothing else ranks for.
  const artists = (await all<{ slug: string }>(
    "SELECT slug FROM artists ORDER BY work_count DESC",
  )).map((artist) => ({
    url: `${origin}/artist/${artist.slug}`,
  }));

  const venues = (await all<{ slug: string }>("SELECT slug FROM venues")).map((venue) => ({
    url: `${origin}/venue/${venue.slug}`,
  }));

  const exhibitions = (await all<{ slug: string }>("SELECT slug FROM exhibitions")).map(
    (exhibition) => ({
      url: `${origin}/exhibition/${exhibition.slug}`,
    }),
  );

  // Public profiles only. A private diary must not be advertised as existing.
  const people = (await all<{ handle: string }>(
    "SELECT handle FROM users WHERE is_private = 0",
  )).map((person) => ({
    url: `${origin}/u/${person.handle}`,
  }));

  return [...staticPages, ...works, ...artists, ...venues, ...exhibitions, ...people];
}

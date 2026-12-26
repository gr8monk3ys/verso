import { db } from "@/lib/db";
import { searchArtists } from "@/lib/domain/artists";
import { memberJson, workJson } from "@/lib/domain/phone-api";
import { searchLists, searchPeople } from "@/lib/domain/search-store.mjs";
import { searchWorks, worksByTag } from "@/lib/domain/works";
import { forMember } from "@/lib/phone-route";

/** The catalogue, artists, members and public lists for `?q=`, or the works under `?tag=`. */
export const GET = forMember(async ({ user, request }) => {
  const params = new URL(request.url).searchParams;
  const query = (params.get("q") ?? "").trim().slice(0, 200);
  const tag = (params.get("tag") ?? "").trim().slice(0, 100);
  if (tag) {
    return { works: (await worksByTag(tag)).map(workJson), artists: [], members: [], lists: [] };
  }
  if (query.length < 2) return { works: [], artists: [], members: [], lists: [] };
  const store = await db();
  const works = await searchWorks(query, { limit: 60 });
  return {
    works: works.map((work) => ({ ...workJson(work), average: work.avg_rating })),
    artists: (await searchArtists(query)).map((artist) => ({
      slug: artist.slug,
      name: artist.display_name,
      works: artist.work_count,
    })),
    members: (await searchPeople(store, user.id, query)).map(memberJson),
    lists: (await searchLists(store, user.id, query)).map((list) => ({
      slug: list.slug,
      title: list.title,
      handle: list.handle,
      works: list.item_count,
    })),
  };
});

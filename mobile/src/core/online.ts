/**
 * The half of the app that needs signal: other people, the whole catalogue and
 * the account. The diary does not go through here (sync.ts).
 */
import { NoSignal, SignedOut, type Api, type Method } from "./sync.ts";

/** Verso answered, and the answer was no. The message is for the member. */
export class Refused extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Ask Verso one thing. Rejects with NoSignal when nobody, or somebody else,
 * answered: a guest wifi's page is not JSON with an `error` in it.
 */
export async function call<T>(api: Pick<Api, "send">, method: Method, path: string, json?: unknown): Promise<T> {
  const { status, body } = await api.send(method, path, json).catch((cause: unknown) => {
    throw new NoSignal("no answer", { cause });
  });
  if (status === 204) return undefined as T;
  const answer = body as { error?: unknown } | null;
  if (!answer || typeof answer !== "object") throw new NoSignal(`not an answer from Verso (${status})`);
  if (status >= 200 && status < 300) return answer as T;
  if (typeof answer.error !== "string") throw new NoSignal(`not an answer from Verso (${status})`);
  if (status === 401) throw new SignedOut(answer.error);
  throw new Refused(status, status >= 500 ? "Something went wrong at Verso. Try again in a minute." : answer.error);
}

/** What to tell the member about anything `call` rejects with. */
export function inWords(error: unknown): string {
  if (error instanceof Refused) return error.message;
  if (error instanceof SignedOut) return "Your session has ended. Sign in again to see this.";
  return "No signal. This part of Verso needs it; your diary and logging do not.";
}

/** The next page after what is shown. Something logged meanwhile shifts the pages, so nothing is shown twice. */
export function joined<T extends { id: number }>(shown: T[], next: T[]): T[] {
  const ids = new Set(shown.map((item) => item.id));
  return [...shown, ...next.filter((item) => !ids.has(item.id))];
}

/** Where an alert leads, if the app has that page. Alerts carry the web's own paths. */
export function screenFor(path: string | null): string | null {
  return path && /^\/(work|artist|sighting)\/[\w%-]+$|^\/u\/\w+(\/list\/[\w%-]+)?$/.test(path) ? path : null;
}

// ----------------------------------------------- what /api/v1 answers with --

export type WorkCard = { id: number; slug: string; title: string; artist: string; date: string; image: string | null };
export type Member = { id: number; handle: string; displayName: string; bio: string };
export type Person = Omit<Member, "bio">;
export type ListCard = { slug: string; title: string; handle: string; works: number };
export type ArtistCard = { slug: string; name: string };

export type Post = {
  id: number;
  member: Person;
  mine: boolean;
  work: WorkCard;
  venue: { id: number; name: string } | null;
  seenOn: string | null;
  datePrecision: string;
  rating: number | null;
  review: string | null;
  photo: string | null;
  isPrivate: boolean;
  encounter: string;
  tags: string[];
  likes: number;
  comments: number;
  liked: boolean;
  createdAt: string;
};

export type Comment = { id: number; member: Person; body: string; mine: boolean; removed: boolean; createdAt: string };
export type SightingPage = { sighting: Post; comments: Comment[] };

export type FeedPage = { posts: Post[]; suggested: (Member & { overlap: number })[]; unread: number };
export type PopularPage = { label: string; works: (WorkCard & { average: number | null; loggers: number })[] };
export type SearchPage = {
  works: (WorkCard & { average?: number | null })[];
  artists: (ArtistCard & { works: number })[];
  members: Member[];
  lists: ListCard[];
};

export type WorkPage = {
  work: WorkCard & { medium: string };
  checked: boolean;
  artists: ArtistCard[];
  venue: { id: number; slug: string; name: string; onView: boolean; room: string | null } | null;
  rating: { average: number | null; count: number; buckets: number[] };
  reviews: Post[];
  recent: Post[];
  mine: Post[];
  tags: string[];
  related: WorkCard[];
  lists: ListCard[];
  myLists: { id: number; title: string }[];
  watched: boolean;
  favourite: boolean;
  favouritesFull: boolean;
};

export type ArtistPage = {
  artist: { slug: string; name: string; born: number | null; died: number | null };
  seen: number;
  total: number;
  average: number | null;
  followed: boolean;
  works: (WorkCard & { myRating: number | null; onView: string | null })[];
};

export type MemberPage = {
  member: Member;
  mine: boolean;
  private: boolean;
  blocked: boolean;
  followed: boolean;
  profile: null | {
    homeCity: string | null;
    works: number;
    sightings: number;
    days: number;
    reviews: number;
    following: number;
    followers: number;
    favourites: (WorkCard & { rating: number | null })[];
    artists: (ArtistCard & { sightings: number })[];
    lists: ListCard[];
    posts: Post[];
  };
};

export type PeoplePage = {
  following: (Member & { followed: boolean })[];
  followers: (Member & { followed: boolean })[];
  interests: { kind: "artist" | "venue" | "tag"; key: string; name: string }[];
};

export type StatsPage = {
  works: number;
  sightings: number;
  days: number;
  venues: number;
  average: number | null;
  buckets: number[];
  months: { month: string; sightings: number }[];
  artists: (ArtistCard & { sightings: number })[];
  places: { name: string; sightings: number }[];
  revisited: { slug: string; title: string; artist: string; times: number }[];
  tags: string[];
};

export type ListPage = {
  list: { id: number; slug: string; title: string; description: string; isPublic: boolean; isRanked: boolean; handle: string };
  mine: boolean;
  works: (WorkCard & { note: string })[];
};
export type ListsPage = { mine: (ListCard & { isPublic: boolean })[]; lists: ListCard[] };
export type WatchPage = { works: (WorkCard & { onView: string | null })[] };
export type AlertsPage = { alerts: { id: number; body: string; path: string | null; createdAt: string; read: boolean }[] };

export type Profile = { displayName: string; bio: string; homeCity: string; isPrivate: boolean };
export type AccountPage = { profile: Profile; blocked: Member[] };

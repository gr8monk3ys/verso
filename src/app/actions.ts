"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  authenticate,
  createSession,
  currentUser,
  endSession,
  registerUser,
  requireUser,
  setSessionCookie,
} from "@/lib/auth/session";
import {
  createSighting,
  deleteSighting,
  sightingPatchFromForm,
  updateSighting,
} from "@/lib/domain/sightings";
import { parseSightingForm } from "@/lib/domain/sighting-form";
import {
  addComment,
  follow,
  isFollowing,
  markNotificationsRead,
  recordEvent,
  toggleInterest,
  toggleLike,
  unfollow,
} from "@/lib/domain/social";
import {
  addToList,
  createList,
  deleteList,
  moveListItem,
  removeFromList,
  toggleWatch,
} from "@/lib/domain/lists";
import { addFavouriteWork, removeFavouriteWork } from "@/lib/domain/favourites";
import { recordRecognition } from "@/lib/recognition";
import { db, get } from "@/lib/db";
import { checkRateLimit, clearRateLimit, proxiedClientAddress } from "@/lib/rate-limit.mjs";

const actor = () => requireUser("/");

// ------------------------------------------------------------------ auth ---

export type AuthState = { error?: string } | undefined;

/**
 * Only same-origin relative paths are honoured as a post-sign-in destination.
 * An open redirect on a login form is how phishing gets a legitimate domain in
 * the address bar.
 */
function safeNext(value: FormDataEntryValue | null): string | null {
  const next = String(value ?? "");
  return /^\/(?!\/)[\w\-./?=&%]*$/.test(next) ? next : null;
}

export async function signInAction(_state: AuthState, formData: FormData): Promise<AuthState> {
  const identifier = String(formData.get("identifier") ?? "");
  const password = String(formData.get("password") ?? "");

  const key = `signin:${identifier.trim().toLowerCase()}`;
  const limit = await checkRateLimit(await db(), key);
  if (!limit.ok) return { error: limit.error };

  const result = await authenticate(identifier, password);
  if (!result.ok) return { error: result.error };
  await clearRateLimit(await db(), key);
  await setSessionCookie(await createSession(result.userId));
  redirect(safeNext(formData.get("next")) ?? "/");
}

/**
 * Everyone's sign-ups share this ceiling. It is high because it has to let a
 * busy day through: set low, one person refreshing a form locks the door for
 * everybody. The per-address limit below is the real brake, where it can run.
 */
const SIGNUP_CEILING = { max: 200 };

export async function signUpAction(_state: AuthState, formData: FormData): Promise<AuthState> {
  const store = await db();
  // The header is the client's to write unless a proxy of ours overwrites it, as Vercel always does.
  const address = process.env.VERSO_TRUST_PROXY === "1" || process.env.VERCEL
    ? proxiedClientAddress((await headers()).get("x-forwarded-for"))
    : null;
  if (address) {
    const perAddress = await checkRateLimit(store, `signup:${address}`);
    if (!perAddress.ok) return { error: perAddress.error };
  }
  const limit = await checkRateLimit(store, "signup", SIGNUP_CEILING);
  if (!limit.ok) return { error: limit.error };

  const result = await registerUser({
    handle: String(formData.get("handle") ?? ""),
    displayName: String(formData.get("display_name") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  });
  if (!result.ok) return { error: result.error };
  await setSessionCookie(await createSession(result.userId));
  redirect("/onboarding");
}

export async function signOutAction() {
  await endSession();
  redirect("/");
}

// -------------------------------------------------------------- sightings --

export async function logSightingAction(formData: FormData) {
  const user = await actor();
  const input = parseSightingForm(formData);
  if ("error" in input) {
    redirect(`/search?error=${encodeURIComponent(input.error)}`);
  }

  if (!(await createSighting({ ...input, userId: user.id }))) {
    redirect(`/search?error=${encodeURIComponent("There is no such work.")}`);
  }

  // Recognition telemetry, when the capture screen supplied it (§13 guardrail).
  const rank = formData.get("recognition_rank");
  if (rank != null && rank !== "") {
    await recordRecognition({
      userId: user.id,
      venueId: input.venueId ?? null,
      topWorkId: Number(formData.get("recognition_top") ?? 0) || null,
      chosenWorkId: input.workId,
      chosenRank: Number(rank),
      topScore: Number(formData.get("recognition_score") ?? 0) || null,
    });
  }

  const work = await get<{ slug: string }>("SELECT slug FROM works WHERE id = ?", input.workId);
  revalidatePath("/");
  revalidatePath(`/u/${user.handle}`);
  if (work) revalidatePath(`/work/${work.slug}`);

  const next = String(formData.get("next") ?? "");
  redirect(next || (work ? `/work/${work.slug}` : `/u/${user.handle}`));
}

export async function updateSightingAction(formData: FormData) {
  const user = await actor();
  const id = Number(formData.get("sighting_id"));
  // Only the fields the form posted. This action serves partial forms — the
  // queue's RateRow posts nothing but a rating — and a field a form never
  // rendered must not be written back as its empty value: that flipped
  // private sightings public and erased private notes when rating from the
  // queue.
  await updateSighting(id, user.id, sightingPatchFromForm(formData));
  revalidatePath("/me/queue");
  revalidatePath(`/u/${user.handle}`);
  const next = String(formData.get("next") ?? "");
  if (next) redirect(next);
}

export async function deleteSightingAction(formData: FormData) {
  const user = await actor();
  await deleteSighting(Number(formData.get("sighting_id")), user.id);
  revalidatePath(`/u/${user.handle}`);
  const next = String(formData.get("next") ?? "");
  if (next) redirect(next);
}

// ----------------------------------------------------------------- social --

/**
 * Write-path limits.
 *
 * Auth was rate limited from the start; the social write paths were not, which
 * left comment and follow spam with nothing in the way but a report queue nobody
 * is staffing yet. The numbers are set well above real use and only bite scripts:
 * 30 comments an hour is far more than anybody writes about paintings, and 120
 * follows an hour is more than a person can meaningfully choose.
 *
 * Deliberately *not* applied to logging a sighting. A visit is fifteen works and
 * a retrospective import is hundreds in a sitting — throttling the core loop to
 * stop spam would break the one behaviour the product exists to encourage, and a
 * flood of sightings harms nobody else's feed the way a flood of comments does.
 */
const WRITE_LIMITS = {
  comment: { max: 30, windowMs: 60 * 60 * 1000 },
  follow: { max: 120, windowMs: 60 * 60 * 1000 },
  like: { max: 300, windowMs: 60 * 60 * 1000 },
  list: { max: 30, windowMs: 60 * 60 * 1000 },
};

export async function toggleLikeAction(formData: FormData) {
  const user = await actor();
  if (!(await checkRateLimit(await db(), `like:${user.id}`, WRITE_LIMITS.like)).ok) {
    revalidatePath(String(formData.get("next") ?? "/"));
    return;
  }
  await toggleLike(user.id, Number(formData.get("sighting_id")));
  revalidatePath(String(formData.get("next") ?? "/"));
}


export async function addCommentAction(formData: FormData) {
  const user = await actor();
  if (!(await checkRateLimit(await db(), `comment:${user.id}`, WRITE_LIMITS.comment)).ok) {
    redirect(String(formData.get("next") ?? "/"));
  }
  await addComment(user.id, Number(formData.get("sighting_id")), String(formData.get("body") ?? ""));
  revalidatePath(String(formData.get("next") ?? "/"));
}

export async function toggleFollowAction(formData: FormData) {
  const user = await actor();
  if (!(await checkRateLimit(await db(), `follow:${user.id}`, WRITE_LIMITS.follow)).ok) {
    revalidatePath(String(formData.get("next") ?? "/"));
    return;
  }
  const targetId = Number(formData.get("user_id"));
  if (await isFollowing(user.id, targetId)) await unfollow(user.id, targetId);
  else await follow(user.id, targetId);
  revalidatePath(String(formData.get("next") ?? "/"));
}

/** Follow or stop following an artist, venue or tag. Counts against the same limit as following people. */
export async function toggleInterestAction(formData: FormData) {
  const user = await actor();
  if ((await checkRateLimit(await db(), `follow:${user.id}`, WRITE_LIMITS.follow)).ok) {
    await toggleInterest(user.id, String(formData.get("kind")), String(formData.get("key")));
  }
  revalidatePath(String(formData.get("next") ?? "/"));
}

export async function toggleWatchAction(formData: FormData) {
  const user = await actor();
  await toggleWatch(user.id, Number(formData.get("work_id")));
  revalidatePath(String(formData.get("next") ?? "/"));
}

/**
 * Add or remove one of the four works on a profile.
 *
 * Both refusals the store can return are already prevented by the page — the
 * button only renders on a work you have logged, and it renders disabled once
 * four slots are taken. They can still be reached by a form left open in another
 * tab, so the reason is passed back in the query string rather than swallowed:
 * a button that silently does nothing is the worst of the three outcomes.
 */
export async function toggleFavouriteAction(formData: FormData) {
  const user = await actor();
  const workId = Number(formData.get("work_id"));
  const next = safeNext(formData.get("next")) ?? "/";

  if (formData.get("undo")) {
    await removeFavouriteWork(user.id, workId);
    revalidatePath(next);
    return;
  }

  const result = await addFavouriteWork(user.id, workId);
  revalidatePath(next);
  if (!result.ok) redirect(`${next}?favourite=${result.reason}`);
}

export async function markNotificationsReadAction() {
  const user = await actor();
  await markNotificationsRead(user.id);
  revalidatePath("/notifications");
}

// ------------------------------------------------------------------ lists --

export async function createListAction(formData: FormData) {
  const user = await actor();
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return;
  if (!(await checkRateLimit(await db(), `list:${user.id}`, WRITE_LIMITS.list)).ok) return;
  const list = await createList({
    userId: user.id,
    title,
    description: String(formData.get("description") ?? ""),
    isPublic: formData.get("is_public") === "on",
    isRanked: formData.get("is_ranked") === "on",
  });
  const workId = Number(formData.get("work_id"));
  if (workId) await addToList(list.id, user.id, workId);
  redirect(`/u/${user.handle}/list/${list.slug}`);
}

export async function addToListAction(formData: FormData) {
  const user = await actor();
  await addToList(Number(formData.get("list_id")), user.id, Number(formData.get("work_id")));
  revalidatePath(String(formData.get("next") ?? "/"));
}

export async function removeFromListAction(formData: FormData) {
  const user = await actor();
  await removeFromList(Number(formData.get("list_id")), user.id, Number(formData.get("item_id")));
  revalidatePath(String(formData.get("next") ?? "/"));
}

/** Swap a list item with its neighbour — the whole reorder UI is two arrows. */
export async function moveListItemAction(formData: FormData) {
  const user = await actor();
  const direction = formData.get("direction") === "up" ? "up" : "down";
  await moveListItem(
    Number(formData.get("list_id")),
    user.id,
    Number(formData.get("item_id")),
    direction,
  );
  revalidatePath(String(formData.get("next") ?? "/"));
}

export async function deleteListAction(formData: FormData) {
  const user = await actor();
  await deleteList(Number(formData.get("list_id")), user.id);
  redirect(`/u/${user.handle}/lists`);
}

// ----------------------------------------------------------------- events --

export async function recordEventAction(kind: string, meta?: unknown) {
  const user = await currentUser();
  await recordEvent(user?.id ?? null, kind, meta);
}

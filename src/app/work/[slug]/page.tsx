import Link from "next/link";
import { signInPath } from "@/lib/auth/sign-in-path";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import { currentUser } from "@/lib/auth/session";
import { currentStaff } from "@/lib/auth/staff";
import { db } from "@/lib/db";
import { missingWork } from "@/lib/domain/missing-works.mjs";
import { UncheckedNotice } from "@/components/UncheckedNotice";
import {
  popularReviews,
  recentSightingsForWork,
  sightingsForUser,
} from "@/lib/domain/sightings";
import {
  mergedWorkSlug,
  ratingSummary,
  relatedWorks,
  topTagsForWork,
  whereIsIt,
  workBySlug,
} from "@/lib/domain/works";
import { activeVenues, openExhibitionsAt } from "@/lib/domain/venues";
import { artistsForWork } from "@/lib/domain/artists";
import { isWatched, listsFeaturingWork, listsForUser } from "@/lib/domain/lists";
import { MAX_FAVOURITES, favouriteCount, isFavourite } from "@/lib/domain/favourites";
import { commentsFor, likedByUser } from "@/lib/domain/social";
import { Plate } from "@/components/Plate";
import { Stars } from "@/components/Stars";
import { LogForm } from "@/components/LogForm";
import { SightingItem } from "@/components/SightingItem";
import { displayArtist, displayTitle, formatSeenOn, originalTitle, pluralize, todayIso } from "@/lib/format";
import {
  addToListAction,
  addCommentAction,
  toggleFavouriteAction,
  toggleWatchAction,
} from "@/app/actions";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const work = await workBySlug(slug);
  if (!work || (await missingWork(await db(), work.id))) return { title: "Not here — Verso" };
  const maker = displayArtist(work.artist_display);
  return pageMetadata({
    path: `/work/${work.slug}`,
    title: `${displayTitle(work.title)}, ${maker} — Verso`,
    description: `${[maker, work.date_display].filter(Boolean).join(", ")}. Where it hangs, how people rate it, and what they wrote after standing in front of it.`,
  });
}

export default async function WorkPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ favourite?: string }>;
}) {
  const { slug } = await params;
  const { favourite: favouriteError } = await searchParams;
  const work = await workBySlug(slug);
  if (!work) {
    const merged = await mergedWorkSlug(slug);
    if (merged) permanentRedirect(`/work/${merged}`);
    notFound();
  }

  const user = await currentUser();
  const unchecked = await missingWork(await db(), work.id);
  if (unchecked && !(user && user.id === unchecked.user_id) && !(await currentStaff())) notFound();
  const summary = await ratingSummary(work.id);
  const makers = await artistsForWork(work.id);
  const display = await whereIsIt(work.id);
  const reviews = await popularReviews(work.id, 8, user?.id ?? null);
  const recent = await recentSightingsForWork(work.id, 8, user?.id ?? null);
  const tags = await topTagsForWork(work.id);
  const related = await relatedWorks(work, 6);
  const inLists = await listsFeaturingWork(work.id, user?.id ?? null);
  const venues = (await activeVenues()).map((venue) => ({
    id: venue.id,
    name: venue.name,
    city: venue.city,
  }));
  const logVenueId = display?.venue_id ?? work.home_venue_id ?? null;
  // Mapped to fresh objects, same as venues above: postgres rows are plain objects, but keeping this explicit map is
  // null-prototype, which a client component prop refuses to serialize.
  const openShows = logVenueId
    ? (await openExhibitionsAt(logVenueId)).map((show) => ({ id: show.id, title: show.title }))
    : [];
  const mine = user ? await sightingsForUser(user.id, { workId: work.id, viewerId: user.id }) : [];
  const watched = user ? await isWatched(user.id, work.id) : false;
  const favourited = user ? await isFavourite(user.id, work.id) : false;
  const favouritesFull = user ? (await favouriteCount(user.id)) >= MAX_FAVOURITES : false;
  const myLists = user ? await listsForUser(user.id, user.id) : [];
  const liked = user ? await likedByUser(user.id, reviews.map((review) => review.id)) : new Set<number>();
  const path = `/work/${work.slug}`;
  const maxBar = Math.max(1, ...summary.distribution.map((bucket) => bucket.count));

  return (
    <article className="wide pb-10">
      {unchecked && <UncheckedNotice status={unchecked.status} />}
      <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,max-content)_minmax(20rem,26rem)] lg:items-start">
        {/* The one screen where the picture is the subject: whole, never cropped. */}
        <div className="-mx-4 flex justify-center px-4 sm:mx-0 sm:px-0 lg:justify-start">
          <Plate
            title={work.title}
            artist={work.artist_display}
            imageUrl={work.image_url}
            whole
            named
            className={work.image_url ? "max-h-[70vh] lg:max-h-[82vh]" : ""}
          />
        </div>
        <div className="min-w-0">
        <header>
          <h1 className="display text-4xl leading-[1.08]">
            {displayTitle(work.title)}
          </h1>
          {/* The work page is the one screen with room for the original script,
              and the only place a reader can check the English against it. */}
          {originalTitle(work.title) && (
            <p className="mt-2 text-lg leading-snug text-[var(--color-muted)]">
              {originalTitle(work.title)}
            </p>
          )}
          <p className="mt-3 text-lg text-[var(--color-muted)]">
            {/* Linked where the maker resolved to an artist page; plain text for
                the unattributed, which is 62% of what hangs at the Met. */}
            {makers.length > 0
              ? makers.map((maker, index) => (
                  <span key={maker.id}>
                    {index > 0 && ", "}
                    <Link href={`/artist/${maker.slug}`} className="underline">
                      {maker.display_name}
                    </Link>
                  </span>
                ))
              : displayArtist(work.artist_display)}
            {work.date_display ? ` · ${work.date_display}` : ""}
          </p>
          {work.medium && <p className="mt-1 text-sm text-[var(--color-muted)]">{work.medium}</p>}

          <div className="mt-4 flex items-center gap-3">
            {summary.average != null ? (
              <>
                <Stars value={Math.round(summary.average * 2)} size="md" />
                <span className="text-sm text-[var(--color-muted)]">
                  {summary.average.toFixed(1)} · {pluralize(summary.count, "rating")}
                </span>
              </>
            ) : (
              <span className="text-sm text-[var(--color-muted)]">No ratings yet</span>
            )}
          </div>
        </header>

      {/* Where is it? The answer nobody else can give (§10.3). */}
      <section className="mt-6 border-y rule py-4 text-sm">
        {display ? (
          <>
            <p>
              On view at{" "}
              <Link href={`/venue/${display.venue_slug}`} className="underline">
                {display.venue_name}
              </Link>
              {display.location_label ? `, ${display.location_label}` : ""}.
            </p>
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              {display.source === "institutional"
                ? "Published by the museum"
                : `Reported by ${pluralize(display.sighting_count, "visitor sighting")}` +
                  ` · confidence ${(display.confidence * 100).toFixed(0)}%`}
              {display.last_seen_on ? ` · last confirmed ${formatSeenOn(display.last_seen_on)}` : ""}
            </p>
          </>
        ) : (
          <p className="text-[var(--color-muted)]">
            {work.venue_slug && (
              <>
                Kept at{" "}
                <Link href={`/venue/${work.venue_slug}`} className="underline">
                  {work.venue_name}
                </Link>
                .{" "}
              </>
            )}
            Not currently known to be on view. If you see it, logging it puts it back
            on the map.
          </p>
        )}
      </section>

      {user ? (
        <section className="mt-4 space-y-3">
          <LogForm
            workId={work.id}
            venues={venues}
            defaultVenueId={logVenueId}
            today={todayIso()}
            next={path}
            exhibitions={openShows}
          />

          {favouriteError && (
            <p className="slip px-4 py-2 text-sm">
              {favouriteError === "full"
                ? `Your favourites are full. Remove one on your profile to make room.`
                : `You can only favourite a work you have logged.`}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <form action={toggleWatchAction}>
              <input type="hidden" name="work_id" value={work.id} />
              <input type="hidden" name="next" value={path} />
              <button className={watched ? "btn btn-ghost" : "btn"}>
                {watched ? "✓ On your watchlist" : "Want to see"}
              </button>
            </form>

            {/* Only offered on a work you have logged — the top four is a record
                of what you stood in front of, not a poster wall. */}
            {mine.length > 0 && (
              <form action={toggleFavouriteAction}>
                <input type="hidden" name="work_id" value={work.id} />
                <input type="hidden" name="next" value={path} />
                {favourited && <input type="hidden" name="undo" value="1" />}
                <button
                  className={favourited ? "btn btn-ghost" : "btn"}
                  disabled={!favourited && favouritesFull}
                  title={
                    !favourited && favouritesFull
                      ? `You have ${MAX_FAVOURITES} favourites. Remove one on your profile first.`
                      : undefined
                  }
                >
                  {favourited ? "★ A favourite" : "☆ Favourite"}
                </button>
              </form>
            )}

            {myLists.length > 0 && (
              <form action={addToListAction} className="flex gap-2">
                <input type="hidden" name="work_id" value={work.id} />
                <input type="hidden" name="next" value={path} />
                <select name="list_id" aria-label="List" className="field py-1.5 text-sm">
                  {myLists.map((list) => (
                    <option key={list.id} value={list.id}>
                      {list.title}
                    </option>
                  ))}
                </select>
                <button className="btn whitespace-nowrap px-3 py-1.5 text-sm">Add to list</button>
              </form>
            )}
          </div>

          {mine.length > 0 && (
            <div className="slip px-4 py-3 text-sm">
              <p className="caption mb-1">You&apos;ve seen this {mine.length}×</p>
              <ul aria-label="Your sightings of this work">
                {mine.map((sighting) => (
                  <li key={sighting.id} className="flex items-center gap-2">
                    <Link href={`/sighting/${sighting.id}`} className="inline-block py-1 underline">
                      {formatSeenOn(sighting.seen_on, sighting.date_precision)}
                    </Link>
                    <Stars value={sighting.rating} />
                    {sighting.venue_name && (
                      <span className="text-[var(--color-muted)]">{sighting.venue_name}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ) : (
        <p className="mt-4 text-sm text-[var(--color-muted)]">
          <Link href={signInPath(path)} className="underline">
            Sign in
          </Link>{" "}
          to log this work.
        </p>
      )}
        </div>
      </div>

      <div className="max-w-3xl">

      {summary.count > 0 && (
        <section className="mt-12">
          <h2 className="section-title mb-4">Ratings</h2>
          <div className="flex items-end gap-1">
            {summary.distribution.map((bucket) => (
              <div key={bucket.stars} className="flex-1 text-center">
                <div
                  className="mx-auto w-full bg-[var(--color-gilt)]"
                  style={{ height: `${Math.max(2, (bucket.count / maxBar) * 60)}px` }}
                  title={`${bucket.stars} stars · ${bucket.count}`}
                />
                <div className="mt-1 text-xs text-[var(--color-muted)]">{bucket.stars % 1 === 0 ? bucket.stars : "\u00a0"}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {tags.length > 0 && (
        <section className="mt-6">
          <h2 className="section-title mb-4">Tagged</h2>
          <ul className="flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <li key={tag.tag}>
                <Link
                  href={`/search?tag=${encodeURIComponent(tag.tag)}`}
                  className="slip px-2 py-0.5 text-xs text-[var(--color-muted)]"
                >
                  {tag.tag} {tag.n}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-12">
        <h2 className="section-title mb-4">Reviews</h2>
        {reviews.length === 0 ? (
          <p className="text-sm text-[var(--color-muted)]">
            Nobody has written about this yet.
          </p>
        ) : (
          reviews.map((review) => (
            <div key={review.id}>
              <SightingItem
                sighting={review}
                showWork={false}
                liked={liked.has(review.id)}
                canLike={Boolean(user)}
                next={path}
              />
              <Comments sightingId={review.id} viewerId={user?.id ?? null} path={path} canComment={Boolean(user)} />
            </div>
          ))
        )}
      </section>

      {inLists.length > 0 && (
        <section className="mt-12">
          <h2 className="section-title mb-4">Appears in lists</h2>
          <ul className="space-y-1 text-sm">
            {inLists.map((list) => (
              <li key={list.id}>
                <Link href={`/u/${list.handle}/list/${list.slug}`}>{list.title}</Link>{" "}
                <span className="text-xs text-[var(--color-muted)]">
                  @{list.handle} · {pluralize(list.item_count, "work")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {recent.length > 0 && (
        <section className="mt-12">
          <h2 className="section-title mb-4">Recently seen by</h2>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
            {recent.map((sighting) => (
              <li key={sighting.id}>
                <Link href={`/u/${sighting.handle}`}>@{sighting.handle}</Link>
                <span className="ml-1 text-xs text-[var(--color-muted)]">
                  {formatSeenOn(sighting.seen_on, sighting.date_precision)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      </div>
      {related.length > 0 && (
        <section className="mt-12">
          <h2 className="section-title mb-4">Nearby and related</h2>
          <ul className="grid grid-cols-3 gap-x-4 gap-y-6 md:grid-cols-6 md:gap-x-6">
            {related.map((item) => (
              <li key={item.id}>
                <Link href={`/work/${item.slug}`}>
                  <Plate
                    title={item.title}
                    artist={item.artist_display}
                    imageUrl={item.image_url}
                  />
                  <p className="mt-2 truncate text-sm">{displayTitle(item.title)}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Catalogue provenance. If we claim the reconciliation is the product
          work (§10.2), it has to be inspectable. */}
      <section className="mt-14 max-w-3xl border-t rule pt-6 text-sm text-[var(--color-muted)]">
        <h2 className="section-title mb-4">Catalogue record</h2>
        <dl className="grid grid-cols-[8rem_1fr] gap-y-1">
          {work.dimensions && (
            <>
              <dt>Dimensions</dt>
              <dd>{work.dimensions}</dd>
            </>
          )}
          {work.credit_line && (
            <>
              <dt>Credit</dt>
              <dd>{work.credit_line}</dd>
            </>
          )}
          <dt>Source</dt>
          <dd>
            {work.source_url ? (
              <a href={work.source_url} className="underline" rel="noreferrer noopener">
                {work.source_name}
              </a>
            ) : (
              work.source_name
            )}
          </dd>
          <dt>Wikidata</dt>
          <dd>
            {work.wikidata_qid ? (
              <a
                href={`https://www.wikidata.org/wiki/${work.wikidata_qid}`}
                className="underline"
                rel="noreferrer noopener"
              >
                {work.wikidata_qid}
              </a>
            ) : (
              "unreconciled"
            )}
          </dd>
          <dt>Rights</dt>
          <dd>
            {work.image_url
              ? `Image ${work.image_licence ?? "licensed"} · ${work.image_credit ?? work.source_name}`
              : work.is_public_domain
                ? "Public domain work · no image licensed for display here yet"
                : "Rights not cleared · text-only record"}
          </dd>
        </dl>
      </section>
    </article>
  );
}

async function Comments({
  sightingId,
  viewerId,
  path,
  canComment,
}: {
  sightingId: number;
  viewerId: number | null;
  path: string;
  canComment: boolean;
}) {
  const comments = await commentsFor(sightingId, viewerId);
  if (!comments.length && !canComment) return null;

  return (
    <div className="mb-4 ml-4 border-l rule pl-4">
      {comments.map((comment) => (
        <p key={comment.id} className="py-1 text-sm">
          <Link href={`/u/${comment.handle}`} className="text-[var(--color-muted)]">
            @{comment.handle}
          </Link>{" "}
          {comment.body}
        </p>
      ))}
      {canComment && (
        <form action={addCommentAction} className="mt-1 flex gap-2">
          <input type="hidden" name="sighting_id" value={sightingId} />
          <input type="hidden" name="next" value={path} />
          <input name="body" className="field py-1 text-sm" placeholder="Reply" />
          <button className="btn px-3 py-1 text-sm">Post</button>
        </form>
      )}
    </div>
  );
}

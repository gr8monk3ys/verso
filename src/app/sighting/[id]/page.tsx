import { UncheckedNotice } from "@/components/UncheckedNotice";
import { missingWork } from "@/lib/domain/missing-works.mjs";
import Link from "next/link";
import { signInPath } from "@/lib/auth/sign-in-path";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { currentUser } from "@/lib/auth/session";
import { sightingById } from "@/lib/domain/sightings";
import { commentsFor, likedByUser } from "@/lib/domain/social";
import { appealFor, reviewHidden } from "@/lib/domain/moderation.mjs";
import { db } from "@/lib/db";
import { Appeal } from "@/components/Appeal";
import { ReportForm } from "@/components/ReportForm";
import { PhotoInput } from "@/components/PhotoInput";
import { Plate } from "@/components/Plate";
import { ReportedNotice } from "@/components/ReportedNotice";
import { Stars } from "@/components/Stars";
import { photoUrl } from "@/lib/media";
import { displayArtist, displayTitle, formatRelative, formatSeenOn } from "@/lib/format";
import { addCommentAction, toggleLikeAction } from "@/app/actions";
import { attachPhotoAction, removeSightingAction } from "@/app/sighting/actions";

export const dynamic = "force-dynamic";

/**
 * A single sighting, addressable.
 *
 * Without this a review has no URL, which means it cannot be linked, quoted or
 * shared — and §8's V1 goal is that the feed is worth opening, which starts
 * with a thing being worth sending to one person.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  // Metadata must gate exactly like the page: a private sighting's review has
  // no business in a <meta> tag either.
  const sighting = await sightingById(Number(id), (await currentUser())?.id ?? null);
  if (!sighting) return { title: "Not found — Verso" };

  const title = `${sighting.display_name} on ${displayTitle(sighting.work_title)}`;
  const description = sighting.review
    ? sighting.review.slice(0, 180)
    : `${displayTitle(sighting.work_title)} by ${displayArtist(sighting.work_artist)}, seen ${formatSeenOn(
        sighting.seen_on,
        sighting.date_precision,
      )}.`;

  return {
    title: `${title} — Verso`,
    description,
    openGraph: {
      title,
      description,
      type: "article",
      images: [`/sighting/${id}/opengraph-image`],
    },
    twitter: { card: "summary_large_image" },
  };
}

export default async function SightingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const { reported } = await searchParams;
  const viewer = await currentUser();
  // Private sightings belong to one person, and a sighting on a private
  // account is private however it is flagged — the same rule the photograph
  // route enforces. Anyone but the owner gets nothing back for one, and
  // neither side of a block gets anything back at all.
  const sighting = await sightingById(Number(id), viewer?.id ?? null);
  if (!sighting) notFound();

  const isOwner = viewer?.id === sighting.user_id;

  const comments = await commentsFor(sighting.id, viewer?.id ?? null);
  const replies = comments.filter((comment) => !comment.removed_at).length;
  const hidden = isOwner && (await reviewHidden(await db(), sighting.id));
  const appealed = hidden ? ((await appealFor(await db(), "sighting", sighting.id))?.status ?? null) : null;
  const liked = viewer ? (await likedByUser(viewer.id, [sighting.id])).has(sighting.id) : false;
  const tags = sighting.tags ? sighting.tags.split(",").filter(Boolean) : [];
  const photo = photoUrl(sighting.photo_path);
  const unchecked = await missingWork(await db(), sighting.work_id);
  const path = `/sighting/${sighting.id}`;

  return (
    <article className="pb-10">
      {reported && <ReportedNotice />}
      {unchecked && <UncheckedNotice status={unchecked.status} />}
      {hidden && (
        <div role="status" className="mb-4 slip px-4 py-3 text-sm">
          <p>
            Staff hid this review from other people after a report. The sighting and its rating
            still show. You can ask staff to look again, once.
          </p>
          <Appeal subjectType="sighting" subjectId={sighting.id} sightingId={sighting.id} status={appealed} />
        </div>
      )}

      <header className="pasted flex gap-4">
        <Link href={`/work/${sighting.work_slug}`} className="w-24 shrink-0 md:w-32" aria-hidden tabIndex={-1}>
          <Plate
            title={sighting.work_title}
            artist={sighting.work_artist}
            imageUrl={sighting.work_image}
          />
        </Link>
        <div className="min-w-0">
          <Link href={`/work/${sighting.work_slug}`} className="display text-2xl leading-tight">
            {displayTitle(sighting.work_title)}
          </Link>
          <p className="mt-1 text-sm text-[var(--color-muted)]">
            {displayArtist(sighting.work_artist)}
            {sighting.work_date ? ` · ${sighting.work_date}` : ""}
          </p>
          <p className="mt-3 text-sm">
            <Link href={`/u/${sighting.handle}`}>{sighting.display_name}</Link>{" "}
            <span className="text-[var(--color-muted)]">
              saw this {formatSeenOn(sighting.seen_on, sighting.date_precision)}
              {sighting.venue_name ? " at " : ""}
            </span>
            {sighting.venue_slug && (
              <Link href={`/venue/${sighting.venue_slug}`}>{sighting.venue_name}</Link>
            )}
          </p>
          <div className="mt-2">
            <Stars value={sighting.rating} size="md" />
          </div>
          {sighting.seen_on && (
            <div
              aria-hidden
              className="stamp mt-5"
              data-word={sighting.encounter === "reproduction" ? "Reproduction" : "Seen"}
              data-day={formatSeenOn(sighting.seen_on, sighting.date_precision)}
            />
          )}
          {sighting.encounter === "reproduction" && (
            <p className="mt-2 inline-block slip px-2 py-0.5 text-[11px] text-[var(--color-muted)]">
              Saw a reproduction, not the original
            </p>
          )}
        </div>
      </header>

      {sighting.review && (
        <p className="mt-6 whitespace-pre-line text-lg leading-relaxed">{sighting.review}</p>
      )}

      {photo && (
        <figure className="mt-6">
          {/* The user's own photograph of the work — not the museum's
              reproduction, and never presented as one. */}
          <img src={photo} alt="" className="w-full border rule" />
          <figcaption className="mt-1 text-xs text-[var(--color-muted)]">
            Photograph by @{sighting.handle}
          </figcaption>
        </figure>
      )}

      {isOwner && !photo && (
        <form action={attachPhotoAction} className="mt-6 slip p-4">
          <p className="caption mb-2">Add your photo</p>
          <input type="hidden" name="sighting_id" value={sighting.id} />
          <PhotoInput className="field text-sm" />
          <button className="btn mt-2 px-3 py-1.5 text-sm">Attach</button>
          <p className="mt-2 text-xs text-[var(--color-muted)]">
            The one you already took. Verso keeps the picture and drops the place and time your phone wrote into the file.
          </p>
        </form>
      )}

      {sighting.private_note && isOwner && (
        <p className="mt-4 border-l-2 rule pl-3 text-sm text-[var(--color-muted)]">
          <span className="caption mr-2">Private note</span>
          {sighting.private_note}
        </p>
      )}

      {tags.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <li key={tag}>
              <Link
                href={`/search?tag=${encodeURIComponent(tag)}`}
                className="slip px-2 py-0.5 text-xs text-[var(--color-muted)]"
              >
                {tag}
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-4 border-y rule py-3 text-sm">
        {viewer ? (
          <form action={toggleLikeAction}>
            <input type="hidden" name="sighting_id" value={sighting.id} />
            <input type="hidden" name="next" value={path} />
            <button className={liked ? "text-[var(--color-stamp)]" : ""}>
              ♥ {sighting.like_count}
            </button>
          </form>
        ) : (
          <span className="text-[var(--color-muted)]">♥ {sighting.like_count}</span>
        )}
        <span className="text-[var(--color-muted)]">
          {formatRelative(sighting.created_at)}
        </span>
        {isOwner && (
          <>
            <Link href={`${path}/edit`} className="ml-auto underline">
              Edit
            </Link>
            <form action={removeSightingAction}>
              <input type="hidden" name="sighting_id" value={sighting.id} />
              <input type="hidden" name="next" value={`/u/${sighting.handle}/diary`} />
              <button className="text-[var(--color-muted)] underline">Delete</button>
            </form>
          </>
        )}
      </div>

      <section className="mt-6">
        <h2 className="section-title mb-2">
          {replies ? `${replies} ${replies === 1 ? "reply" : "replies"}` : "Replies"}
        </h2>
        {comments.map((comment) =>
          comment.removed_at ? (
            <div key={comment.id} role="status" className="border-b rule py-2 text-sm">
              <p className="text-[var(--color-muted)]">
                Staff removed this reply of yours. Only you can see it: <q>{comment.body}</q>
              </p>
              <Appeal
                subjectType="comment"
                subjectId={comment.id}
                sightingId={sighting.id}
                status={comment.appeal}
              />
            </div>
          ) : (
            <div key={comment.id} className="border-b rule py-2 text-sm">
              <p>
                <Link href={`/u/${comment.handle}`} className="text-[var(--color-muted)]">
                  @{comment.handle}
                </Link>{" "}
                {comment.body}
              </p>
              {viewer && viewer.id !== comment.user_id && (
                <details className="text-xs text-[var(--color-muted)]">
                  <summary className="cursor-pointer py-1">Report this reply</summary>
                  <ReportForm subjectType="comment" subjectId={comment.id} next={path} />
                </details>
              )}
            </div>
          ),
        )}
        {viewer ? (
          <form action={addCommentAction} className="mt-3 flex gap-2">
            <input type="hidden" name="sighting_id" value={sighting.id} />
            <input type="hidden" name="next" value={path} />
            <input name="body" className="field" placeholder="Say something" />
            <button className="btn px-3">Post</button>
          </form>
        ) : (
          <p className="mt-3 text-sm text-[var(--color-muted)]">
            <Link href={signInPath(path)} className="underline">
              Sign in
            </Link>{" "}
            to reply.
          </p>
        )}
      </section>

      {viewer && !isOwner && (
        <details className="mt-8 text-xs text-[var(--color-muted)]">
          <summary className="cursor-pointer py-1">Report this review</summary>
          <ReportForm subjectType="sighting" subjectId={sighting.id} next={path} />
        </details>
      )}
    </article>
  );
}

import Link from "next/link";
import { Plate } from "@/components/Plate";
import { Stars } from "@/components/Stars";
import { displayArtist, displayTitle, formatRelative, formatSeenOn } from "@/lib/format";
import type { SightingCard } from "@/lib/domain/sightings";
import { toggleLikeAction } from "@/app/actions";

/**
 * One diary entry.
 *
 * The work comes first and the person second: this is a record of art, and a
 * feed where the avatar outranks the painting is a different product.
 */
export function SightingItem({
  sighting,
  showUser = true,
  showWork = true,
  liked = false,
  canLike = false,
  next = "/",
}: {
  sighting: SightingCard;
  showUser?: boolean;
  /** Off on a Work page, where repeating the title above every review is noise. */
  showWork?: boolean;
  liked?: boolean;
  canLike?: boolean;
  next?: string;
}) {
  const tags = sighting.tags ? sighting.tags.split(",").filter(Boolean) : [];

  return (
    <article
      className={
        showWork
          ? "grid gap-x-10 gap-y-4 border-b rule py-8 first-of-type:pt-2 md:grid-cols-[20rem_minmax(0,1fr)] md:py-12"
          : "border-b rule py-5"
      }
    >
      {showWork && (
        <Link
          href={`/work/${sighting.work_slug}`}
          className={sighting.work_image ? "justify-self-start" : "hidden w-40 md:block"}
          aria-hidden
          tabIndex={-1}
        >
          <Plate
            title={sighting.work_title}
            artist={sighting.work_artist}
            imageUrl={sighting.work_image}
            whole
            className="max-h-[26rem]"
          />
        </Link>
      )}

      <div className="min-w-0 max-w-prose">
        {showWork && (
          <>
            <Link
              href={`/work/${sighting.work_slug}`}
              className="display block text-2xl leading-tight md:text-3xl"
            >
              {displayTitle(sighting.work_title)}
            </Link>
            <p className="mt-1.5 text-[var(--color-muted)]">
              {[displayArtist(sighting.work_artist), sighting.work_date].filter(Boolean).join(", ")}
            </p>
          </>
        )}

        <div className={`${showWork ? "mt-5 " : ""}flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--color-muted)]`}>
          {showUser && (
            <Link href={`/u/${sighting.handle}`} className="font-semibold text-[var(--color-ink)]">
              @{sighting.handle}
            </Link>
          )}
          <Stars value={sighting.rating} />
          <span>{formatSeenOn(sighting.seen_on, sighting.date_precision)}</span>
          {sighting.venue_slug && (
            <Link href={`/venue/${sighting.venue_slug}`}>{sighting.venue_name}</Link>
          )}
          {sighting.encounter === "reproduction" && (
            <span className="slip px-1 py-px">
              reproduction
            </span>
          )}
        </div>

        {sighting.review && (
          <p className="mt-3 whitespace-pre-line text-[17px] leading-relaxed">
            {sighting.review}
          </p>
        )}

        {tags.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <li key={tag}>
                <Link
                  href={`/search?tag=${encodeURIComponent(tag)}`}
                  className="slip px-2 py-1 text-xs text-[var(--color-muted)]"
                >
                  {tag}
                </Link>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 flex items-center gap-5 text-sm text-[var(--color-muted)]">
          {canLike ? (
            <form action={toggleLikeAction}>
              <input type="hidden" name="sighting_id" value={sighting.id} />
              <input type="hidden" name="next" value={next} />
              <button
                type="submit"
                className={`cursor-pointer py-1 ${liked ? "text-[var(--color-gilt)]" : ""}`}
              >
                ♥ {sighting.like_count}
              </button>
            </form>
          ) : (
            sighting.like_count > 0 && <span>♥ {sighting.like_count}</span>
          )}
          {sighting.comment_count > 0 && (
            <Link href={`/sighting/${sighting.id}`}>{sighting.comment_count} comments</Link>
          )}
          <Link href={`/sighting/${sighting.id}`} className="ml-auto">
            {formatRelative(sighting.created_at)}
          </Link>
        </div>
      </div>
    </article>
  );
}

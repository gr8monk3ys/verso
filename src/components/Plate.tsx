/**
 * The image slot for a work.
 *
 * Works still in copyright have no image we are allowed to show (§10.5), and
 * neither do some older ones nobody has photographed freely. Some museums' pictures
 * don't arrive. A text-only Work page is an accepted fallback, so the fallback
 * has to look like a decision rather than a broken <img>. Its place on the
 * wall is kept, with the artist's initials where the picture would hang.
 *
 * Everywhere but the work page the title is printed right beside the plate, so
 * the picture is silent to a screen reader: with the title as its `alt`, every
 * card would be read out twice. A link holding only a plate is a second way to
 * the same page, so it needs `aria-hidden tabIndex={-1}`. The work page passes
 * `named`, and the title is normalised here because the raw one would put
 * "元　廣勝寺　藥師佛法會圖 壁畫|Buddha of Medicine" into a screen reader.
 */
import { PlateImage } from "@/components/PlateImage";
import { displayArtist, displayTitle } from "@/lib/format";

export function Plate({
  title,
  artist,
  imageUrl,
  className = "",
  ratio = "aspect-[4/5]",
  named = false,
  whole = false,
}: {
  title: string;
  artist?: string | null;
  imageUrl?: string | null;
  className?: string;
  ratio?: string;
  /** The picture is the subject of the page, so say what it is. */
  named?: boolean;
  /** At its own shape, never cropped; `className` says how large it may get. */
  whole?: boolean;
}) {
  const label = displayTitle(title);

  const initials = (artist ? displayArtist(artist) : label)
    .replace(/[^\p{L}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

  const back = (
    <div
      className={`${whole ? "aspect-[4/5] w-40" : `${ratio} w-full`} plate-back flex items-center justify-center [container-type:inline-size] ${className}`}
      aria-hidden
    >
      <span className="display text-[30cqw] text-[var(--color-edge)]">
        {initials || "—"}
      </span>
    </div>
  );
  if (!imageUrl) return back;
  return (
    // Catalogue images are remote and licensed per-source; next/image would
    // proxy them through our origin, which is a rights question, not a perf
    // one. Plain <img> keeps the request going to the museum that licensed it.
    <PlateImage
      src={imageUrl}
      alt={named ? label : ""}
      className={whole ? `hung ${className}` : `${ratio} w-full object-cover object-top plate ${className}`}
      // As tall as the back that may take its place, so the page does not jump.
      waiting={whole ? "min-h-50 object-contain object-left-top" : ""}
      back={back}
    />
  );
}

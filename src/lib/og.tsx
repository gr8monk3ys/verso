import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

/**
 * Open Graph cards.
 *
 * §8 calls the Year in Art page Letterboxd's single most effective acquisition
 * surface, and §14's sixth question — is there a path that isn't organic —
 * doesn't have an answer yet. So the one lever available is making every
 * shared link look like something worth opening: a work page pasted into a
 * group chat should show the work and its rating, not a grey favicon.
 *
 * Deliberately typographic and image-free. Most of the catalogue has no image
 * we may reproduce (§10.5), so a card design that depends on artwork imagery
 * would be broken for the majority of pages — and a card that is *sometimes*
 * beautiful is worse than one that is always right.
 */

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

// The same materials as globals.css.
const LINEN = "#c5b9a0";
const PINE = "#bb925e";
const LABEL = "#ece7d8";
const INK = "#241a12";
const MUTED = "#4a4033";
const PRINT = "#36566e";
const STAMP = "#4b2a86";

const font = (file: string) => readFile(join(process.cwd(), "assets/fonts", file));

/** The mark, inlined — an OG renderer cannot fetch our own static files. */
function Mark({ size = 44 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 128 128">
      <rect x="22" y="14" width="84" height="100" fill="none" stroke={INK} strokeWidth="8" />
      <rect x="22" y="61" width="84" height="6" fill={INK} opacity="0.5" />
      <rect x="32" y="82" width="26" height="20" fill={STAMP} />
    </svg>
  );
}

/**
 * Stars drawn as shapes. Typed as "★" the renderer has no glyph for them and
 * asks a font service for one on every image, which fails without a network.
 */
function Stars({ rating }: { rating: number | null }) {
  if (rating == null) return null;
  const star = "M12 1.6l3.2 6.6 7.2 1-5.2 5.1 1.2 7.2L12 18.1l-6.4 3.4 1.2-7.2L1.6 9.2l7.2-1z";
  return (
    <div style={{ display: "flex", gap: 4 }}>
      {Array.from({ length: Math.ceil(rating / 2) }, (_, index) => {
        // The last star of an odd rating is a half: the same shape, seen through half the window.
        const half = rating % 2 === 1 && index === Math.floor(rating / 2);
        return (
          <svg key={index} width={half ? 20 : 40} height={40} viewBox={half ? "0 0 12 24" : "0 0 24 24"}>
            <path d={star} fill={STAMP} />
          </svg>
        );
      })}
    </div>
  );
}

export async function ogCard({
  eyebrow,
  title,
  subtitle,
  rating,
  stats,
  footer,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  rating?: number | null;
  stats?: { label: string; value: string }[];
  footer?: string;
}) {
  const [latin, latinExt] = await Promise.all([
    font("besley-latin-600-normal.woff"),
    font("besley-latin-ext-600-normal.woff"),
  ]);
  return new ImageResponse(
    (
      // The stretcher bar around the linen, and one label filling it.
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: LINEN,
          border: `26px solid ${PINE}`,
          padding: 26,
          fontFamily: "Besley, Besley Ext",
        }}
      >
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: LABEL,
          color: INK,
          border: `3px solid ${PRINT}`,
          padding: 40,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          {eyebrow && (
            <div
              style={{
                display: "flex",
                fontSize: 24,
                color: MUTED,
                marginBottom: 18,
              }}
            >
              {eyebrow}
            </div>
          )}
          <div
            style={{
              display: "flex",
              fontSize: title.length > 60 ? 52 : 72,
              lineHeight: 1.2,
              // Room for the tails of g and y, which the hidden overflow would cut.
              paddingBottom: 16,
              letterSpacing: -1,
              maxHeight: 278,
              overflow: "hidden",
            }}
          >
            {title}
          </div>
          {subtitle && (
            <div style={{ display: "flex", fontSize: 34, color: MUTED, marginTop: 20 }}>
              {subtitle}
            </div>
          )}
          {rating != null && (
            <div style={{ display: "flex", marginTop: 22 }}>
              <Stars rating={rating} />
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: 48 }}>
            {(stats ?? []).map((stat) => (
              <div key={stat.label} style={{ display: "flex", flexDirection: "column" }}>
                <div style={{ display: "flex", fontSize: 52 }}>
                  {stat.value}
                </div>
                <div
                  style={{
                    display: "flex",
                    fontSize: 20,
                    color: MUTED,
                  }}
                >
                  {stat.label}
                </div>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            {footer && <div style={{ display: "flex", fontSize: 24, color: MUTED }}>{footer}</div>}
            <div style={{ display: "flex", alignItems: "center", gap: 12, borderLeft: `1px solid ${MUTED}`, paddingLeft: 16 }}>
              <Mark />
              <div style={{ display: "flex", fontSize: 30, letterSpacing: 2 }}>
                VERSO
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>
    ),
    {
      ...OG_SIZE,
      fonts: [
        { name: "Besley", data: latin, weight: 600 },
        { name: "Besley Ext", data: latinExt, weight: 600 },
      ],
    },
  );
}

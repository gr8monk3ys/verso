# Brand

Verso looks like a painted gallery wall: deep bottle green, the works hung large
and whole, off-white lettering beside them, and gilt for a rating. The art is the
brightest and the biggest thing on the page. Everything else keeps quiet.

---

## The name

*Verso* is the back of a canvas or a leaf: the side that carries the labels,
the stamps, the inventory numbers and the record of where a work has been. That
is exactly what the product is — the record on the back of the work, saying who
has seen it and what they thought.

---

## The mark

<img src="../public/brand/mark.svg" width="120">

A canvas seen from behind: the stretcher frame, its cross brace, and the
provenance label pasted in the corner. The label is the only element in gilt,
because the label is the idea.

Three variants, because one drawing cannot serve 16px and 512px:

| File | Use |
|---|---|
| `public/brand/mark.svg` | Full mark. Inherits `currentColor`, so it works on either background. |
| `public/brand/mark-solid.svg` | Small sizes. The vertical brace is dropped — below about 32px a 5px stroke turns to mud. Also the favicon and the PWA icon. |
| `public/brand/mark-maskable.svg` | Android maskable icon. Everything important sits inside the 80% safe circle, since the platform crops to a squircle, a circle or a teardrop. |
| `public/brand/wordmark.svg` | Mark plus letterspaced wordmark, for headers and README-scale use. |

Rendered PNGs (`icon-192`, `icon-512`, `icon-maskable-512`, `apple-icon`) are
generated from the SVGs and committed in `public/`.

**Don't:** recolour the label to anything but the gilt, add a gradient, or set
the wordmark in a sans.

---

## Colour

| Token | Hex | Role |
|---|---|---|
| `--color-wall` | `#13221c` | The background, the header and the tab bar |
| `--color-panel` | `#1c3028` | A lifted surface: a form, a notice, a tag, an empty place |
| `--color-field` | `#0d1814` | Inside a field |
| `--color-ink` | `#f5f2e9` | Text, and the fill of the main button |
| `--color-muted` | `#a9bab0` | Artists, dates, captions, second lines |
| `--color-line` | `#30483d` | Rules between rows, an unfilled star |
| `--color-edge` | `#728c7f` | The edge of a button or a field, a bar that is not a rating |
| `--color-gilt` | `#f2bd57` | Ratings, focus, the logo's label |

Gilt means *a rating* or *Verso itself*. If it starts to mean "this button is
important" it stops meaning either, so the main button is ink.

One theme, dark: it is used in dim galleries, and a picture on a dark wall is lit.
`tests/look.test.mjs` fails when a pair of these colours that carries words falls
below 4.5:1. The phone app uses the same names and values.

---

## The pieces

- **Hung** (`.hung`, the phone's `Hung`): a picture at its own shape, never
  cropped, never framed. The feed, a work and a sighting each lead with one.
- **Plate** (`.plate`): a picture cropped 4:5 to stand in a grid or a row.
- **Slip** (`.slip`): a lifted surface, for what needs one. Never around a picture,
  and never around a page's title.
- **Width:** a page is a readable column from the left edge. What is hung goes the
  full width: give it `wide`, or `wide-within` when only one section of it is.

Pictures have square corners, because paintings do. Controls are rounded by 8px,
10 on the phone.

---

## Type

Titles and headings are set in **Besley**, a Clarendon: the letter of printed
inventory labels. On the web it is set light and large; the phone carries one weight. It is one variable file of 37 KB, served
from Verso itself, and the page shows in Georgia until it arrives, so the
capture screen never waits for it in a basement. Everything you read or press is
in the phone's own sans. Text grows with the size a person sets on their phone, up to
twice ours, and titles up to half as much again: use the app's `Text`, never React Native's.

Headings are in sentence case. No small capitals and no wide letterspacing.
`.display` sets a title, `.section-title` a heading inside a page, `.caption` the
small words under a figure or over a field.

Besley is under the SIL Open Font Licence (`assets/fonts/OFL.txt`).

---

## Voice

Plain, specific, and never breathless. The product is for people who look at art
carefully; writing at them in growth-team exclamation marks is the fastest way
to lose them.

- "Log the art you actually see." — not "Track your art journey!"
- "Nobody has written about this yet." — not "Be the first to review!"
- "Not currently known to be on view." — say what is true, including when the
  answer is that we don't know.
- Microcopy carries the reasoning where it helps: *"Saved on this device and
  synced when there's signal."*

---

## Share cards

`src/lib/og.tsx` generates a 1200×630 Open Graph card per work, profile, sighting
and Year in Art page: off-white Besley on the green wall, with the
mark and wordmark bottom-right.

They are **typographic and image-free by design**. Most of the catalogue has no
image Verso may reproduce (see [`DATA.md`](DATA.md)), so a card design that
depended on artwork imagery would be broken for the majority of pages — and a
card that is sometimes beautiful is worse than one that is always right.

---

## The placeholder

A work with no picture we may show keeps its place on the wall: `.plate-back` is
an empty panel with the artist's initials where the picture would hang. It has to
look like a decision, because it is one (see [`DATA.md`](DATA.md)). In the feed on
a phone it is left out, and the title leads.

# Brand

Verso looks like the back of a canvas: raw linen held by pine stretcher bars,
paper labels pasted on it, and a violet stamp. The art stays the brightest thing
on the page, because everything around it is the colour of cloth, wood and paper.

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
provenance label pasted in the corner. The label is the only element in the
stamp's violet, because the label is the idea.

Three variants, because one drawing cannot serve 16px and 512px:

| File | Use |
|---|---|
| `public/brand/mark.svg` | Full mark. Inherits `currentColor`, so it works on either background. |
| `public/brand/mark-solid.svg` | Small sizes. The vertical brace is dropped — below about 32px a 5px stroke turns to mud. Also the favicon and the PWA icon. |
| `public/brand/mark-maskable.svg` | Android maskable icon. Everything important sits inside the 80% safe circle, since the platform crops to a squircle, a circle or a teardrop. |
| `public/brand/wordmark.svg` | Mark plus letterspaced wordmark, for headers and README-scale use. |

Rendered PNGs (`icon-192`, `icon-512`, `icon-maskable-512`, `apple-icon`) are
generated from the SVGs and committed in `public/`.

**Don't:** recolour the label to anything but the violet, add a gradient, or set
the wordmark in a sans.

---

## Colour

| Token | Hex | Material | Role |
|---|---|---|---|
| `--color-linen` | `#c5b9a0` | Raw linen | Background |
| `--color-pine` | `#bb925e` | Stretcher bar | The header, the phone tab bar, the uprights on a wide screen. Words on it are always ink. |
| `--color-label` | `#ece7d8` | Pasted paper | Labels, forms, notices, buttons |
| `--color-ink` | `#241a12` | Printed letters | Text, and the fill of the main button |
| `--color-muted` | `#4a4033` | Faded print | Dates, captions, second lines |
| `--color-line` | `#9d8e73` | A pencil line | Rules between rows |
| `--color-edge` | `#786a51` | | The edge of a button or a field |
| `--color-print` | `#36566e` | Label printer's blue | The double rule on a pasted label. Nothing else. |
| `--color-stamp` | `#4b2a86` | Customs stamp ink | Ratings, stamps, focus, the logo's label |

Violet means *a rating* or *Verso itself*. If it starts to mean "this button is
important" it stops meaning either, so the main button is ink.

One theme. `tests/look.test.mjs` fails when a pair of these colours that carries
words falls below 4.5:1. The phone app uses the same names and values.

---

## The pieces

- **Pasted label** (`.pasted`): cut corners and a double blue rule, like a gummed
  inventory label. It carries the one thing a page is about, and a page has one.
- **Slip** (`.slip`): plain paper with a hairline, for everything else that needs
  a surface.
- **Stamp** (`.stamp`): the date on a sighting, set a little off square. One to a
  page. Its words come from attributes, because the page already says them.
- **Bar** (`.bar`): pine, for the frame around the page and nothing inside it.

---

## Type

Titles and headings are set in **Besley**, a Clarendon: the letter of printed
inventory labels and shipping stamps. It is one variable file of 37 KB, served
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
and Year in Art page: a label on linen, framed in pine, set in Besley, with the
mark and wordmark bottom-right.

They are **typographic and image-free by design**. Most of the catalogue has no
image Verso may reproduce (see [`DATA.md`](DATA.md)), so a card design that
depended on artwork imagery would be broken for the majority of pages — and a
card that is sometimes beautiful is worse than one that is always right.

---

## The placeholder

A work with no picture we may show hangs face to the wall: `.plate-back` draws
the back of a canvas with the artist's initials on its label. It has to look like
a decision, because it is one (see [`DATA.md`](DATA.md)).

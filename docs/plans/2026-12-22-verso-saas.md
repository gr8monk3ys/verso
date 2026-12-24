# Verso as a product: web, phone and a paid tier

Owner's ask (2026-12-22): finish Verso end to end "as an actual saas that would
work just like letterboxd but for art pieces", with full support on web and in a
mobile app.

## Where it stands

`main` has the first version. Fifteen pull requests from December (#35 to #49)
were closed unmerged when the repository was archived. #49 contains the other
fourteen. This branch starts from it, so nothing in them is written twice.

| Letterboxd has | Verso, with #49 | Gap |
|---|---|---|
| Accounts, diary, half stars, reviews, tags | Yes, and logging works offline | Phone app has no API to use |
| Likes, comments, follows, feed, alerts | Yes | Likes on lists |
| Lists, watchlist, four favourites | Yes | Cloning a list |
| Profiles, stats, Year in Art | Yes | |
| Search: works, artists, people, lists, reviews | Yes | |
| A page for nearly everything, with a poster | 10,000 Met works, **no pictures** | The biggest gap |
| Add what is missing | A request that staff answer | A member cannot log it today |
| Import and export | JSON both ways, CSV out | CSV in |
| Block, report, appeals, private accounts, deletion | Yes | |
| Paid tier | No | All of it |
| iPhone and Android | An installable web page | All of it |
| Live | Not deployed anywhere | Hosting, mail, domain |

## What makes it different

Musento, Museum Log and Art Journal log a visit or a "moment". Verso logs the
single work, knows what is on the wall in the room you are in, and does both
with no signal. That stays the bet.

## Order of work

1. **Catalogue with pictures.** Met public-domain images through its API (CC0),
   Art Institute of Chicago (CC0), then the world's best-known works from
   Wikidata (CC0 data, pictures only where Commons marks the file public domain
   or CC0). Works still in copyright stay text only. A member can add a missing
   work and log it at once; staff merge duplicates with the tool from #42.
2. **API for the phone.** `/api/v1`, JSON, a bearer token per device, over the
   same `src/lib/domain` functions the pages use. One rule set, two clients.
3. **Paid tier, "Patron".** Stripe Checkout and customer portal, test keys only
   until the owner switches. Logging, social features, lists and export stay
   free, and so does every past Year in Art. Patron adds deeper stats, list
   cloning, a profile backdrop from works you have logged, and a mark on the
   profile. See `docs/PAYMENTS.md`.
4. **Phone app.** Expo in `mobile/`, iPhone and Android from one codebase, the
   same pattern as DuoUp. Not a web wrapper: App Review guideline 4.2 refuses a
   repackaged website. Camera, offline diary and queue, and everything a member
   does on the web, including report, block and account deletion.
5. **A look of its own.** The back of a canvas: linen, stretcher bars, pasted
   labels and stamps, in place of black and gold. Same tokens on web and phone.
6. **Ready to launch.** Vercel and Neon, scheduled mail, a mail vendor adapter,
   store listing text, privacy answers, CI that builds the Android app and
   photographs both clients.

## Rules

Failing test first; `./scripts/verify` and `npm run check` green; screenshots
from CI. No live key, no deploy, no merge and no store submission without the
owner's yes. `schema.sql` is idempotent: only `IF NOT EXISTS` additions.

## What it costs to run

Checked 2026-12-22. Neon has a free plan (1 GB) that fits the catalogue and an
early diary. Vercel is the owner's existing Pro team. Pictures load from the
museums. Apple is $99 a year, Google Play $25 once, a domain about $12 a year,
and Stripe takes its share of each payment. A new personal Google account must
run a closed test with 12 people for 14 days in a row before release.

## What only the owner can do

Unarchive the repository. Run the catalogue build, which needs network access to
the museums. Later: Stripe account and price, domain, mail vendor, Apple and
Google developer accounts, store agreements, each go-live.

## The trade

Verso competes for evenings with Remedi, BetEdge and Blog AI, the three chosen
for the first ten customers by 15 February. The code does not need the owner.
The store accounts, 12 testers, first members and staff moderation do. The
cheapest path is to build now and launch after mid-February.

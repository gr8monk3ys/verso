<img src="docs/screenshots/desktop-home.webp" alt="Verso's home page: the words Log the art you actually see above a row of paintings on a dark green wall" width="100%">

# Verso

A diary for artworks. Letterboxd, but the unit is a single painting, bronze or altarpiece you stopped in front of, with a date, a rating and a note.

**[verso-diary.vercel.app](https://verso-diary.vercel.app)** · [What isn't built](docs/ROADMAP.md) · Made by [Lorenzo Scaturchio](https://lscaturchio.xyz)

Verso logs works, not visits. A dedicated gallery-goer sees maybe 15 exhibitions a year, too few to form a habit. One visit holds fifteen things worth logging. Everything else in the app protects that decision:

- **The log screen stays put.** Log a work and it lines up the next one.
- **Rating can wait.** Nobody writes criticism in front of a Rothko with a queue behind them. Log now, rate that evening.
- **No signal needed.** Gallery basements have none, so a sighting is written to the device first and synced later.

| | | | |
|---|---|---|---|
| ![Wheat Field with Cypresses, with the gallery it hangs in and a Log this work button](docs/screenshots/phone-work.webp) | ![Popular this week: Cypresses first, then an Egyptian ushabti](docs/screenshots/phone-popular.webp) | ![Search results for monet: two artists, then works with the museum each is in](docs/screenshots/phone-search.webp) | ![A year of logging as a bar chart, and how one person spreads their ratings](docs/screenshots/phone-stats.webp) |
| **A work**: where it hangs right now | **Popular**, counted by person | **Search** by title, artist, medium or place | **Stats**: when, where, how you rate |

*The people in these pictures are demo accounts. The art is real.*

## Run it

Needs Node 24. The catalogue is committed, so loading it needs no network, and the database runs in-process.

```bash
git clone https://github.com/gr8monk3ys/verso && cd verso
npm install
npm run db:reset && npm run db:seed && npm run db:demo
npm run dev            # http://localhost:3000
```

Sign in as `priya` with the password `verso-demo`.

## What it does

- **Log** from the camera or from search. It suggests works and never logs one by itself.
- **Half-star ratings**, reviews, tags, private notes and your own photo.
- **Honest dates.** "Some time in 2019" is a real answer, and shows as *2019*, not 1 January.
- **Reproductions** count as a different kind of encounter. Seeing the poster isn't seeing the painting.
- **Artist pages** with everything on view and how much of it you've seen.
- **Follows, likes, replies, lists**, and a want-to-see list that tells you when a work goes on display.
- **Yours to take.** CSV and JSON export with museum and Wikidata identifiers. Deleting your account deletes it.

The full list of gaps is in the [roadmap](docs/ROADMAP.md). The main ones: suggestions come from what hangs in the room, since no recognition model is connected, and Verso isn't in the App Store or on Google Play. It installs from the browser instead (iOS: Share, *Add to Home Screen*). A native [Expo](https://expo.dev/) app is written, in [`mobile/`](mobile), and hasn't been submitted.

## The catalogue is real

| Source | Works | |
|---|---|---|
| The Met | 10,000 | every one with a gallery number, so on the wall when it was read |
| Art Institute of Chicago | 3,591 | nearly all with a gallery |
| Wikidata | 7,425 | the best-known works of other museums |

The Met's open data has a `Gallery Number` field, filled in only when an object is physically on display. It's the closest thing anyone publishes to "what is on the wall today". Verso starts from it, and each sighting then keeps it current: *this work, this place, this date*.

Matching works to Wikidata is graded against the museum's own answers. In the committed run, 120 Met works were matched by accession number: 119 agreed, 0 were wrong, and one has conflicting ground truth. [docs/DATA.md](docs/DATA.md) has the sources, thresholds and image rights.

## It measures its own bet

Whether people will log single works is an open question, so the thresholds that would answer it are computed live, at `/internal/metrics` and by `npm run metrics`. On demo data the command prints a `GENERATED DATA` banner, because those numbers prove the instrument works and nothing else.

<details>
<summary>How the gates and the catalogue check work</summary>

The V0 and V1 gates describe users. On a seeded database they are computed from the personas in `scripts/lib/demo.mjs`, which are tuned to clear these thresholds, and the JSON carries `"dataset": "demo"`.

The guardrail describes the catalogue. The Met publishes its own Wikidata Q-number for each object, so the reconciler can be graded against ground truth:

```bash
npm run eval:catalogue          # live, a few minutes against WDQS
npm run eval:catalogue:replay   # regrade the committed run, no network
```

The result is committed to `data/eval/reconciliation.json`, and `npm run metrics` gates on it. An unmeasured guardrail fails rather than passing quietly.

Recognition acceptance is reported below the gates, as telemetry. On demo data it comes from a hardcoded rate in the seeder, so it can't gate anything until real people are tapping suggestions.

</details>

## Under the hood

Next.js 16, React 19, TypeScript, Tailwind 4 and Postgres. One query layer runs against an in-process [PGlite](https://pglite.dev) store on a laptop or a single server, and a managed Neon database on serverless. No ORM.

<details>
<summary>Architecture</summary>

```
src/lib/db/schema.sql        the object model
src/lib/domain/*.ts          typed query layer (server-only)
src/lib/domain/*.mjs         logic shared by the app, the scripts and the tests
src/lib/offline/queue.ts     IndexedDB sighting queue + venue catalogue cache
src/lib/recognition/         provider interface; no-model default
src/lib/og.tsx               Open Graph card generator
scripts/ingest/              Met, AIC, Wikidata reconciliation
mobile/                      the Expo app, with its own packages
tests/                       node:test, in-memory databases, no mocks
```

**Why some modules are `.mjs`.** Anything the ingest scripts, the app and the tests all need (sighting writes, display inference, metric definitions, text matching, the anonymisation policy) is plain JS taking a database handle. One implementation, no build step between the CLI and the server, and the tests drive the real code path rather than a copy of it.

**Recognition is behind an interface** and defaults to no model at all: `gallery-prior` shortlists what is on the wall in the room you're in and says so, rather than implying a match. Set `VERSO_RECOGNITION=http` and `VERSO_RECOGNITION_URL` to plug in a real one. Whichever is active: always show alternates, never write a sighting without an explicit tap, and record what was offered against what was chosen.

**Patrons** is a yearly payment through Stripe's own pages. It's off unless Stripe is set up, and takes test keys only; see `src/lib/billing.ts` and [docs/PAYMENTS.md](docs/PAYMENTS.md).

</details>

<details>
<summary>Commands</summary>

| | |
|---|---|
| `npm run dev` / `build` / `start` | the app |
| `npm test` | unit tests, no network, no fixtures on disk |
| `npm run lint` | fails on a promise nobody awaits |
| `npm run check` | typecheck, lint, dependency boundaries, tests, build |
| `npm run verify` | `check` plus a seeded database and the metric gates |
| `npm run db:reset` / `db:seed` / `db:demo` | database lifecycle |
| `npm run ingest:met` / `catalogue:build` / `reconcile` | catalogue pipeline: the Met's list, then other museums and pictures |
| `npm run metrics` | the gates |
| `npm run preflight` | is this safe to put strangers on? |
| `npm run backup` / `backup:verify` / `backup:drill` | snapshot, checksum, rehearse a restore |

</details>

<details>
<summary>The phone app</summary>

The same accounts and data as the web app: the diary, the feed, search, reviews, profiles, lists, alerts, and joining, blocking, reporting and deleting an account. Bringing a diary in or taking it out as a file, mail preferences, the year page and Patron are on the web only. Push notifications, sync while closed and a share-sheet target aren't built. With the web app running on port 3000:

```bash
cd mobile && npm ci
npm run check                    # types, tests on real SQLite, both bundles
npm run test:screens             # every screen, against `npm run e2e:server` on port 3187
npx expo run:ios                 # needs Xcode
EXPO_PUBLIC_API_URL=http://10.0.2.2:3000 npx expo run:android   # needs JDK 17
```

`EXPO_PUBLIC_API_URL` is the web app's address, fixed when the app is built. Anything but this machine has to be https. Store text and pictures are in [`mobile/store/`](mobile/store/README.md).

</details>

## Deploy it

Three shapes, one codebase: systemd, a container, or Vercel with Neon. [ops/DEPLOY.md](ops/DEPLOY.md) has the sequence for each, and [`ops/verso.env.example`](ops/verso.env.example) explains every setting.

Run `npm run preflight` first. It checks what is fine on a laptop and loses users in production (mail that goes nowhere, no offsite backup, a demo dataset, a non-https origin) and exits non-zero if any of them would block a launch.

<details>
<summary>By hand, health checks and backups</summary>

```bash
VERSO_PGLITE_PATH=/var/lib/verso/pgdata \
VERSO_MEDIA_DIR=/var/lib/verso/media \
VERSO_BASE_URL=https://verso.example \
VERSO_STAFF_BOOTSTRAP=your-handle \
NODE_ENV=production npm run build && npm start
```

`node scripts/preflight.mjs --send-test you@example.com` puts a real message through the configured mail transport.

`/api/health` returns 200 with the catalogue size, or 503 when the database is unreachable. Point the load balancer at that rather than at `/`.

**Backups.** The catalogue rebuilds from The Met in fifteen seconds. The sightings, and the on-view record derived from them, rebuild from nothing.

On serverless, backups are Neon's job: it takes managed backups and offers point-in-time restore.

On one box, `npm run backup` writes one snapshot of the store, a copy of the media, and a manifest with a checksum and row counts, keeps the newest few, and hands the directory to `VERSO_BACKUP_HOOK` to copy offsite. `npm run backup:verify` re-checks the checksum; `npm run backup:drill` restores the newest backup into a scratch directory and compares the row counts. `ops/verso-backup.{service,timer}.example` runs all of it hourly.

A local store can be open in one process only, so while the app runs the backup asks the app for the snapshot, at `/api/backup` on loopback, and the app answers only to `VERSO_BACKUP_TOKEN` (32 characters or more). Set the same token for both. A restore over the live store needs the app stopped, and is refused otherwise.

</details>

## Read more

[Product requirements](docs/PRD.md) · [Decisions](docs/DECISIONS.md) · [Data](docs/DATA.md) · [Brand](docs/BRAND.md) · [Roadmap](docs/ROADMAP.md) · [Glossary](GLOSSARY.md)

The name is the back of a canvas, where the label says where a work has been and who has seen it.

## Licence

[GPL-3.0-or-later](LICENSE). Catalogue metadata is CC0 from The Metropolitan Museum of Art's Open Access initiative, the Art Institute of Chicago and Wikidata. Verso is not affiliated with any museum.

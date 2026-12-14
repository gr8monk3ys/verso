# Finish Verso: the e2e suite, then the roadmap

Owner's ask (2026-12-13): finish Verso end to end, with multiple agents. Scope
chosen by the owner: the Playwright suite plus the whole of `docs/ROADMAP.md`
that code alone can finish.

## Goal

Every user journey in the README is proven in a real browser on every PR, and
each roadmap item below ships as its own PR, so `docs/ROADMAP.md` ends up
listing only what needs the owner: a store account, a mail vendor, a model, or
new catalogue data.

## Out of scope

Native apps (store accounts, signing, devices). Choosing a mail vendor and
proving delivery to a real inbox. A real recognition model. New venues, public
sculpture, an exhibitions refresh cadence (data work, not code). Translation
(needs a choice of languages). Testing with a screen reader (axe is not one).
Deploying Verso anywhere. Items under "Deliberately not planned".

## Order of work

Each row is one PR from its own worktree, on its own `E2E_PORT`. A wave starts
when the previous one has merged, because later waves edit files earlier ones
change. The plan was reviewed against the code on 2026-12-13; the constraints
that review found are written into the rows.

### Wave 0: the e2e suite

`e2e/*.spec.ts`, `playwright.config.ts`, a step in `ci.yml`. Done when
`npm run test:e2e` passes twice from a cold database and the CI `check` job
runs it.

Two PRs, in this order. The suite kept failing on a React hydration error
(#418) that re-rendered whole pages on the client; it is a React bug
(facebook/react#35210) fixed in the React that Next 16.2 and later bundle, so
the Next 16 upgrade lands first, on its own. The suite follows, with the two
fixes it needed: the landing page's "popular" query (9 s on the demo
catalogue, now 0.1 s) and the writes that were never awaited.

### Wave 1

| Item | Seam and constraints | Acceptance check |
|---|---|---|
| Shared rate-limit store | `rate_limits` table; `src/lib/rate-limit.mjs` becomes async over one upsert; all 9 call sites await it, and `clearRateLimit` is awaited before the redirect. Sign-up is keyed per client IP only when `VERSO_TRUST_PROXY` is set, with a raised global ceiling as the backstop | Tests on a file-backed store: hit the limit, close and reopen, still blocked; `Promise.all` of max+5 calls admits exactly max. `tests/security.test.mjs` updated, not weakened |
| One-box backups on Postgres | PGlite has no cross-process lock, so a second process must never open a live store. `src/lib/db/driver.mjs` gains `dump()` (PGlite `dumpDataDir`) and a pid lockfile that refuses a second opener; a token-guarded loopback route lets the timer snapshot through the running app; the CLI opens the store itself only when the app is down; restore uses `loadDataDir`. No new dependency. `scripts/lib/backup.mjs`, `scripts/backup.mjs`, `scripts/restore.mjs`, `ops/verso-backup.*`, `scripts/lib/preflight.mjs`. Found while building: `preflight` opened the live store beside the app, and a failed open was cached for the life of the process; both fixed here | Tests on a file-backed store: a snapshot taken during a loop of paired inserts restores with every pair whole; the CLI exits non-zero while another process holds the store; manifest checksums verify. `npm run backup && npm run backup:verify && npm run backup:drill` on a seeded store |
| Scorer for anonymous works | Two steps in one PR. (a) The Wikidata provider returns medium, culture and dimensions, and the label-arm cache is re-recorded (a live WDQS run). (b) `scoreCandidate` in `src/lib/text.mjs` uses them; the record builder and decision rule duplicated in `scripts/ingest/reconcile.mjs` and `scripts/eval-reconciliation.mjs` become one | `eval-reconciliation --arm label --limit 40 --replay` has zero wrong accepts and more correct accepts on anonymous works than before (both numbers in the PR); `npm run eval:catalogue:replay` and the guardrail unchanged; tests show no auto-accept on title alone |
| Merge duplicate works | The reconciliation actions were silent no-ops until the wave 0 suite fixed them. Changed while building: the plan kept the merged row and marked it `merged_into`, but 56 queries read `works` and each one that lists works would have needed to leave merged rows out. Instead `mergeWork` in `src/lib/domain/reconciliation.mjs` moves every row that points at the merged work to the one that stays, inside one transaction, deletes the merged row and records its slug in a new `work_redirects` table that the work page follows. A re-ingest does not bring the row back: the catalogue seed looks works up by source identifier, and those moved. Two works with different Q-numbers are refused. A phone that was offline through a merge still sends the merged record's id, so the redirect keeps that id and the sighting write follows it. The queue's contested Q-number groups gain the second way to settle them: the claimants are one object | The list of columns `mergeWork` moves is compared in a test with the database's own foreign keys to `works`, so a new table cannot be forgotten. Tests cover every table including the unique-key collisions (identifiers, inclusions, open displays, list items, watchlist, favourites and their positions, `work_artists` and `artists.work_count`), the refusals, and a failure part way leaving both works intact. E2E through `/internal/reconciliation`: merging a contested group removes it from the queue, the kept work shows the other's sighting, and the old slug redirects. Accept and reject have no e2e: the demo data queues no candidates, and their store functions are unit-tested |
| Floating promises fail the build | The wave 0 suite found ten writes that were never awaited (password change, account deletion, profile save, work request, staff bootstrap, the reset page, three reconciliation actions). `tsc` cannot see them. Add ESLint with `typescript-eslint` and two rules only, `no-floating-promises` and `no-misused-promises`, wired into `npm run check`, `./scripts/verify`, the pre-commit hook and CI as `npm run lint` (`next lint` went with Next 16). Seventeen async functions in `.mjs` modules had a JSDoc `@returns` without `Promise<…>`, which hid two of the ten from `tsc` and from lint alike; those types are corrected in the same PR | Reverting any one of the wave 0 awaits makes `npm run lint` fail and name the line; `npm run lint` is clean on main with no disables |
| Visibility holes | `src/lib/domain/sightings.ts`, `social.ts`, `src/app/account/actions.ts`. One rule, written once as the SQL fragment `PUBLIC_SIGHTINGS` in `sighting-store.mjs` (plus `canSeeSighting` for a single id, which adds blocks), read by the feed, work page, exhibition page, diaries and permalink in place of the `sightings` table: `review_public = 0` hides the text everywhere but the owner's own view, and so does an upheld report on the sighting (a staff hide is read from the report, because `review_public` is the owner's own switch and they could turn it back on); blocks apply to every query that lists other people's sightings; `toggleLike` and `addComment` refuse a sighting the actor cannot see; changing a password revokes outstanding reset tokens; public counts and averages on work, venue and artist pages leave out sightings that are private or belong to a private account. Found while building: the venue pages counted every sighting with no filter at all, card rows carried other people's private notes to the server components, and artist reviews, the exhibition list and "who to follow" ignored blocks or private sightings; all read the fragment now | Tests first, one per hole: a hidden review's text is absent from each of the five surfaces; a like or comment on a private sighting's id is refused; a reset link issued before a password change no longer works. E2E: the staff "hide" test also checks the feed and the permalink |
| Global search | `src/app/search/page.tsx`, `src/lib/domain/search-store.mjs` (new: the query builder the catalogue search shares, and the people, list and review searches, each taking the viewer). Works match without accents and without a leading article in the query. The accent-free text is a new generated column, `works.search_text`, which replaces `search`: one block in `schema.sql` swaps them on the first boot and checks first, so no later boot locks the table. People, lists and reviews are matched by plain substring on folded text, which reads every row: fine at this size, marked in the code for when reviews pass about a hundred thousand. They are left out while a venue, a tag or "on view" narrows the search | E2E: one query returns a matching work, user, list and review, each linked. Tests: a private user, a `review_public = 0` sighting, a private list and a blocked user never appear; an unaccented query and a query without the article find the work; an older database searches the same after its next boot |
| Slow staff queries | `overlookedWorks` and `attentionByRoom` in `src/lib/domain/institutional.mjs` make the Fifth Avenue venue dashboard take 7 to 10 s on the demo catalogue. Measuring showed the cause is not the query shape: PGlite has no autovacuum, so the local database never has planner statistics and every join is planned as if each table held one row. The app runs `ANALYZE` once at boot when the database is local (`src/lib/db/index.ts`); managed Postgres analyses itself. `attentionByRoom` also loses its per-room subquery | The dashboard's queries return the same rows as before and the page answers in under 2 s on the demo data (both timings in the PR); a test pins the per-room figures |

### Wave 2

| Item | Seam and constraints | Acceptance check |
|---|---|---|
| Edit a sighting's work | `changeSightingWork` in `sighting-store.mjs`, one transaction; `changeSightingWorkAction` in `src/app/sighting/actions.ts`; a new page `/sighting/<id>/edit/work` that searches the catalogue and offers one button per result, linked from the edit page (no change to `EditSightingForm.tsx`: a search inside that form would have needed client code for a rare action). Everything on the sighting stays. It becomes display evidence for the new work as a new log would, the exhibition is kept only if the new work is in it, and a favourite of the old work goes with the owner's last sighting of it. The old work's display keeps its count, as it does when a sighting is deleted | E2E: change the work on a sighting; the diary and both work pages follow. Tests: only the owner, only to a work that exists; a reproduction asserts no display; watchers of the new work are told once |
| Import | New `/me/import`, JSON format from `/me/export` only, sightings only (`importSightings` in `src/lib/domain/export-store.mjs`, which now also holds the export query). Adds only what the diary lacks: a sighting is the same one when it is of the same work, logged at the same second and seen on the same day, counted so that two such sightings in a file stay two. That covers a file imported twice, a member's own export, and a diary that went to another account and came back; the first draft keyed only on `client_uuid` and would have doubled a diary on its own export. `client_uuid = import:<handle>:<sighting_id>:<logged_at>` remains, so two imports arriving together cannot both write a row. Works are found by slug, then merge redirect, then Wikidata id, then Met object id; a work the catalogue lacks is named and left out | Tests: 25 random diaries read the same in the other account and a second import adds nothing; own export adds nothing; out and back adds nothing; an import keeps `logged_at`, sends no watcher notification and asserts no display; 400 damaged files are refused whole or accounted for row by row. E2E: lena21's diary arrives in kit20's with review, rating, date and private note |
| Feed filters; follow artists, venues and tags | `interests (user_id, kind, key)` keyed by artist or venue slug or tag text (artist ids change when the catalogue is rebuilt); the feed query moved to `src/lib/domain/feed-store.mjs` and takes `reviewsOnly` and `venue`; `FollowInterest` button on artist, venue and `/search?tag=` pages; filter links on `/` (`?reviews=1`, `?venue=slug`, venues the member follows); the owner's `/u/<handle>/following` lists them | `tests/feed.test.mjs`: 20 random worlds compared with the rules (followed person, artist, venue or tag; never the viewer's own, a private sighting, a private member or a block in either direction), pages add up to the whole, both filters. E2E `e2e/follows.spec.ts` (mo22, nils23): a stranger's sighting arrives by artist, by tag and by venue and leaves when each is unfollowed; reviews only and the venue narrow it |
| Email beyond password reset | `src/lib/mailer.mjs`, `notifyWatchers`, settings. Mail is sent after the sighting transaction commits, never inside it. The digest is triggered through the internal route the backup row added. The unsubscribe token is a stored random value | E2E with a second `webServer` entry as the mail listener: the watchlist alert and a digest arrive; the unsubscribe link stops further mail without signing in. Test: a slow webhook does not delay the sighting write |
| Spam heuristics and appeals | `moderation.mjs`, `screening.mjs`, `/internal/moderation`. "Held" means a filed report, as `screening.mjs` already promises for automation. A staff hide becomes a state the owner cannot undo, and a removed comment is kept, not deleted. A comment gets a report control (today only a sighting has one) | Tests: a new account posting links at volume is reported automatically; an owner cannot un-hide a staff-hidden sighting; a removed comment can be restored. E2E: a user reports a comment; a user appeals once and staff restores |
| Offline search ranks by title | Found by the suite's random work picker: `searchOffline` returned the first eight substring matches in list order, so a work whose title is made of common letters ("The Actor", inside "The Sèvres Manufactory") could not be found by its own title with no signal. Moved to `src/lib/offline/search.mjs` and ranked: title is the query, starts with it, contains it, then the rest | `tests/offline-search.test.mjs` fails before and passes after; the full browser suite is green |
| A sighting shown as logged is on the device | Found when GitHub failed the reload journey once on a branch above this one, and confirmed by reloading at the instant the capture screen said "Saved on this device": 1 time in 20 the sighting was gone. `Capture` listed the sighting before the write to the device, and `tx` in `src/lib/offline/queue.ts` answered before the write had committed. The write now comes first and answers on commit; when the device cannot save, the screen says so and lists nothing. CI keeps the traces of failed journeys | E2E: with the device's storage slowed by 1.5 s, log, reload the moment the screen says logged, and the sighting is queued; with storage refusing the write, the screen says it could not be saved and "This visit" stays empty |
| Small fixes the suite found | Sign-in returns to the page that asked for it (today always `/internal`); a 404 page has its own title; the capture search stops saying "Nothing matching here" while it is still searching; the three log-a-sighting helpers in `e2e/` become one; the offline replay tests run with the service worker again | E2E for each: sign-in from a work page lands back on it; a missing work's title says not found; no "Nothing matching" before the first result arrives |

### Wave 3

| Item | Seam and constraints | Acceptance check |
|---|---|---|
| `style-src` without `'unsafe-inline'` in production | `src/proxy.ts`. Of 29 `style={{}}` props only 12 reach HTML (`og.tsx` draws images): the 7 computed bar widths become SVG attributes, the 5 static ones and `Stars.tsx` become classes | E2E under the production CSP: no console error, and the rating distribution, artist progress, stats, Year in Art and venue dashboard bars have non-zero widths; stars render |
| Accessibility audit | `e2e/a11y.spec.ts` and `e2e/a11y.phone.spec.ts` with `@axe-core/playwright` (new dev dependency: an audit needs a rule engine), fixes across `src/`. Known already: `/search` has no `<h1>` and the phone tab bar has no accessible name | Zero serious or critical axe violations on every page the suite visits; keyboard-only path through sign-in, log, rate |
| Docs match the code | `README.md`, `docs/ROADMAP.md` (all removals happen here, not in the feature PRs), `ci.yml` comments (they still say libsql), screenshots. The README's test count and its "no Content-Security-Policy" line are out of date | Every command in the README runs; the roadmap lists only what is out of scope above. The "metered minute pool" entry goes: the repository is public |

## Rules for every builder

- Failing test first (`tdd`), `./scripts/verify` and `npm run check` green,
  `E2E_PORT=<yours> npm run test:e2e` green from a cold start, and a
  user-visible change gets an e2e spec plus desktop and phone screenshots in
  the PR's Evidence section.
- A new e2e spec claims demo users nobody else uses, from `juno19` to `hana43`,
  as assigned in the brief, and adds its line to the table in `e2e/helpers.ts`.
- The schema is applied on every boot and has no migrations: new tables use
  `CREATE TABLE IF NOT EXISTS`, new columns `ALTER TABLE ... ADD COLUMN IF NOT
  EXISTS`, both in their own block at the end of `schema.sql`.
- Shared logic goes in `.mjs` taking a database handle (README, "Why some
  modules are `.mjs`"); use the terms in `GLOSSARY.md`.
- No new dependency without a reason stated in the PR. No skipped tests.
- Leave `docs/ROADMAP.md` alone; wave 3 edits it once.

## Open questions

None that block. The owner decides separately whether to deploy.

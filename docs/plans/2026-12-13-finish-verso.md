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

### Wave 1

| Item | Seam and constraints | Acceptance check |
|---|---|---|
| Shared rate-limit store | `rate_limits` table; `src/lib/rate-limit.mjs` becomes async over one upsert; all 9 call sites await it, and `clearRateLimit` is awaited before the redirect. Sign-up is keyed per client IP only when `VERSO_TRUST_PROXY` is set, with a raised global ceiling as the backstop | Tests on a file-backed store: hit the limit, close and reopen, still blocked; `Promise.all` of max+5 calls admits exactly max. `tests/security.test.mjs` updated, not weakened |
| One-box backups on Postgres | PGlite has no cross-process lock, so a second process must never open a live store. `src/lib/db/driver.mjs` gains `dump()` (PGlite `dumpDataDir`) and a pid lockfile that refuses a second opener; a token-guarded loopback route lets the timer snapshot through the running app; the CLI opens the store itself only when the app is down; restore uses `loadDataDir`. No new dependency. `scripts/lib/backup.mjs`, `scripts/backup.mjs`, `scripts/restore.mjs`, `ops/verso-backup.*`, `scripts/lib/preflight.mjs` | Tests on a file-backed store: a snapshot taken during a loop of paired inserts restores with every pair whole; the CLI exits non-zero while another process holds the store; manifest checksums verify. `npm run backup && npm run backup:verify && npm run backup:drill` on a seeded store |
| Scorer for anonymous works | Two steps in one PR. (a) The Wikidata provider returns medium, culture and dimensions, and the label-arm cache is re-recorded (a live WDQS run). (b) `scoreCandidate` in `src/lib/text.mjs` uses them; the record builder and decision rule duplicated in `scripts/ingest/reconcile.mjs` and `scripts/eval-reconciliation.mjs` become one | `eval-reconciliation --arm label --limit 40 --replay` has zero wrong accepts and more correct accepts on anonymous works than before (both numbers in the PR); `npm run eval:catalogue:replay` and the guardrail unchanged; tests show no auto-accept on title alone |
| Merge duplicate works | The reconciliation actions were silent no-ops until the wave 0 suite fixed them. A merge sets `works.merged_into` instead of deleting the row, so nothing cascades and `workBySlug` follows it | Test enumerates every table with a `works` foreign key (sightings, list items, watchlist, favourites, identifiers, displays, inclusions, `work_artists`, candidates, `artists.work_count`) including the unique-key collisions. E2E through `/internal/reconciliation`: accept, reject, resolve and merge each change what the page shows, and the old slug redirects |
| Floating promises fail the build | The wave 0 suite found ten writes that were never awaited (password change, account deletion, profile save, work request, staff bootstrap, the reset page, three reconciliation actions). `tsc` cannot see them. Add ESLint with `typescript-eslint` and two rules only, `no-floating-promises` and `no-misused-promises`, wired into `npm run check`, `./scripts/verify`, the pre-commit hook and CI. Replace the dead `next lint` script | Reverting any one of the wave 0 awaits makes `npm run lint` fail and name the line; `npm run lint` is clean on main with no disables |
| Visibility holes | `src/lib/domain/sightings.ts`, `social.ts`, `src/app/account/actions.ts`. One predicate for "this viewer may see this sighting's review" used by the feed, work page, exhibition page, diaries and permalink: `review_public = 0` (also what a staff hide sets) hides the text everywhere but the owner's own view; blocks apply to every query that lists other people's sightings; `toggleLike` and `addComment` refuse a sighting the actor cannot see; changing a password revokes outstanding reset tokens | Tests first, one per hole: a hidden review's text is absent from each of the five surfaces; a like or comment on a private sighting's id is refused; a reset link issued before a password change no longer works. E2E: the staff "hide" test also checks the feed and the permalink |
| Global search | `src/app/search/page.tsx`, `src/lib/domain/works.ts` | E2E: one query returns a matching work, user, list and review, each linked. Tests: a private user, a `review_public = 0` sighting, a private list and a blocked user never appear |

### Wave 2

| Item | Seam and constraints | Acceptance check |
|---|---|---|
| Edit a sighting's work | `src/app/sighting/actions.ts`, `src/components/EditSightingForm.tsx`, `sighting-store.mjs` | E2E: change the work on a sighting; the diary and both work pages follow |
| Import | New `/me/import`, JSON format from `/me/export` only. Idempotent on `client_uuid = import:<handle>:<sighting_id>` | A file exported from one account imports into another with the same rows (photos excluded, they are not exported), and twice adds nothing. Tests: an import keeps `logged_at`, sends no watcher notification and asserts no display |
| Feed filters; follow artists, venues and tags | `feedForUser` in `src/lib/domain/social.ts`, `src/app/page.tsx`, artist and venue pages, `/search?tag=` (after global search, same file) | E2E: following an artist puts a stranger's sighting of that artist's work in the feed; "reviews only" and "this venue" narrow it. Tests: a private or blocked user's sighting never arrives this way |
| Email beyond password reset | `src/lib/mailer.mjs`, `notifyWatchers`, settings. Mail is sent after the sighting transaction commits, never inside it. The digest is triggered through the internal route the backup row added. The unsubscribe token is a stored random value | E2E with a second `webServer` entry as the mail listener: the watchlist alert and a digest arrive; the unsubscribe link stops further mail without signing in. Test: a slow webhook does not delay the sighting write |
| Spam heuristics and appeals | `moderation.mjs`, `screening.mjs`, `/internal/moderation`. "Held" means a filed report, as `screening.mjs` already promises for automation. A staff hide becomes a state the owner cannot undo, and a removed comment is kept, not deleted | Tests: a new account posting links at volume is reported automatically; an owner cannot un-hide a staff-hidden sighting; a removed comment can be restored. E2E: a user appeals once and staff restores |

### Wave 3

| Item | Seam and constraints | Acceptance check |
|---|---|---|
| `style-src` without `'unsafe-inline'` in production | `src/middleware.ts`. Of 29 `style={{}}` props only 12 reach HTML (`og.tsx` draws images): the 7 computed bar widths become SVG attributes, the 5 static ones and `Stars.tsx` become classes | E2E under the production CSP: no console error, and the rating distribution, artist progress, stats, Year in Art and venue dashboard bars have non-zero widths; stars render |
| Accessibility audit | `e2e/a11y.spec.ts` and `e2e/a11y.phone.spec.ts` with `@axe-core/playwright` (new dev dependency: an audit needs a rule engine), fixes across `src/` | Zero serious or critical axe violations on every page the suite visits; keyboard-only path through sign-in, log, rate |
| Docs match the code | `README.md`, `docs/ROADMAP.md` (all removals happen here, not in the feature PRs), `ci.yml` comments, screenshots | Every command in the README runs; the roadmap lists only what is out of scope above. The "metered minute pool" entry goes: the repository is public |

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

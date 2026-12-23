# Deploying Verso

Three supported shapes, same app and same gate: **`npm run preflight` must
pass on the production host before you point strangers at it.** Preflight
knows which shape it is running in and checks accordingly.

The database is Postgres everywhere. Local dev and the one-box shapes use
`@electric-sql/pglite` (an in-process Postgres, WASM — no native addon); with
`DATABASE_URL` set the app talks to that Postgres server through `pg`, a managed
Neon database in the serverless shape. One environment variable decides:

- `DATABASE_URL` unset → a local PGlite store at `VERSO_PGLITE_PATH` (a
  directory, not a file). The one-box shapes. A local Postgres server works too:
  set `DATABASE_URL=postgres://localhost/verso` instead.
- `DATABASE_URL=postgres://…@…neon.tech/…` → managed Neon. The serverless shape.
  **Required on Vercel** — a local store there is ephemeral and per-instance, and
  preflight fails the deploy if it sees that combination. Neon's connection
  string carries its own credentials, so there is no separate auth token.

The operator-supplied blockers, common to every shape:

| Blocker | What it needs |
|---|---|
| mail | `VERSO_MAIL=webhook` + `VERSO_MAIL_WEBHOOK` (+ token/from). Resend's `/emails` is the native contract. Watchlist alerts and the weekly summary go out only when something calls `/api/mail`: on one box, `ops/verso-mail.{service,timer}.example`; on Vercel, the schedule in `vercel.json`, which needs `CRON_SECRET` |
| base url | `VERSO_BASE_URL=https://…` — https, not http |
| dataset | seed the production database *without* `db:demo` |
| backups | serverless: Neon provides managed backups + point-in-time restore. one-box: `VERSO_BACKUP_HOOK` + `VERSO_BACKUP_TOKEN` and the backup timer (see below) |

Plus one warning worth clearing: `VERSO_STAFF_BOOTSTRAP=<your handle>`,
without which `/internal` is unreachable on a fresh deploy.

## Shape 1 — systemd (the original)

`ops/verso.service.example` and `ops/verso.env.example` are the source of
truth; the header of the service file is the install procedure. Node ≥ 24 on
the host, `WorkingDirectory=/srv/verso` load-bearing, data under
`/var/lib/verso`. Pair with `ops/verso-backup.{service,timer}.example`.

## Shape 2 — container (compose)

```bash
cp ops/verso.env.example verso.env   # fill in the table above
docker compose up -d --build
docker compose exec verso node scripts/db.mjs seed
docker compose exec verso node scripts/preflight.mjs
```

The image mirrors the systemd unit: same `/srv/verso` working directory,
same `next start` entry point, runs as the unprivileged `node` user, and the
only writable path is the `verso-data` volume mounted at `/var/lib/verso`
(DB + media). `verso.env` stays on the host — it is env_file'd in, never
baked into the image.

Reverse proxy: terminate TLS in whatever already fronts the host and forward
to `:3000`. Verso sets its own CSP with per-request nonces; don't let the
proxy inject headers over it. With the proxy in place set `VERSO_TRUST_PROXY=1`, so
sign-ups are limited per client address and not only by the shared ceiling.

## Shape 3 — Vercel + Neon (serverless)

The app runs on Vercel Functions with no filesystem: the database is a managed
Neon (Postgres) database and photos are in Vercel Blob. Nothing here has been
run against a real account yet: the app, the seed and the whole unit suite are
tested on an ordinary Postgres server, and Blob is untested.

1. **Database.** Create a Neon project in the same region as the functions
   (Vercel's default is Washington, D.C., so `aws-us-east-1`). Copy the
   *pooled* connection string: the host has `-pooler` in it.
2. **Catalogue.** From a checkout on your own machine, not `db:demo`. It takes
   under a minute and can be run again at any time, also while the site is up:

   ```bash
   DATABASE_URL='postgres://…-pooler….neon.tech/verso?sslmode=require' npm run db:seed
   ```

3. **Project and photos.** `vercel link`, then `vercel blob store add
   verso-photos`, which sets `BLOB_READ_WRITE_TOKEN` by itself. The store must
   be a private one.
4. **Settings**, each with `vercel env add NAME production`:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | the pooled connection string |
   | `VERSO_BASE_URL` | `https://your-domain` |
   | `VERSO_MAIL` | `webhook` |
   | `VERSO_MAIL_WEBHOOK` | `https://api.resend.com/emails` |
   | `VERSO_MAIL_TOKEN` | a Resend key that may only send |
   | `VERSO_MAIL_FROM` | `Verso <verso@your-domain>`, a domain Resend has verified |
   | `CRON_SECRET` | `openssl rand -hex 32` |
   | `VERSO_STAFF_BOOTSTRAP` | your handle |

5. **Deploy.** `vercel --prod`. The build runs `preflight` first and stops if
   a setting above is missing or wrong, or the database holds demo people.
   Preview deployments skip that check; give them a database of their own, never
   the production one.

`vercel.json` also schedules the mail run every 15 minutes.

Before announcing it, on the real address: sign up, log a work with a photo, open the
sighting signed out and see the photo, ask for a password reset and get the
mail, delete the account and see its sightings gone.

Limits to know about: a function takes at most 4.5 MB in one request. The
photo field makes a large photo smaller before sending it and an import file is
limited to 4 MB, so only a large photo sent with scripts turned off is refused.
`db:reset` refuses to run against a server; reset from the Neon console.

---
status: accepted
date: 2026-12-23
---

# Talk to every Postgres server through `pg`

`DATABASE_URL` used to go through `@neondatabase/serverless`, which speaks to Neon's WebSocket proxy and to nothing else. No test could run on it, the documented "local Postgres server" did not work, and a WebSocket may not outlive the request that opened it on some hosts. It now goes through `pg`, over TCP, for Neon and for any other server. On Vercel the pool is handed to `attachDatabasePool`, which closes idle connections before an instance sleeps.

## Consequences

- CI runs the unit suite twice, on PGlite and on a Postgres server (`VERSO_TEST_SERVER`). Doing so the first time found a venue list that took half a second.
- Inside `db.transaction(fn)`, every statement joins the transaction, whichever handle it is made on. On a pool it would otherwise go to another connection and survive a rollback.
- A server is given `schema.sql` once per version of the file, under a lock (`prepareDatabase`), not on every cold start.
- An edge runtime without TCP could not run the app. Nothing here uses one.

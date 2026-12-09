---
name: verify
description: Seeds Verso's local PGlite database with the committed Met catalogue and demo users, boots the Next.js dev server and checks the health endpoint reports 10,000 works.
---

# Verify verso

Needs Node 24+. No network, env file or external database: PGlite writes to the gitignored `data/pgdata/`.

1. Install: `npm ci`
2. Database (destroys and rebuilds `data/pgdata/`): `npm run db:reset && npm run db:seed && npm run db:demo`
3. Start, probe and stop in one command (port 3100 belongs to Playwright's own server):

   ```bash
   (npm run dev -- -p 3142 >/dev/null 2>&1 &)
   for i in $(seq 90); do curl -fsS -o /dev/null localhost:3142/api/health && break; sleep 1; done
   curl -sS -w '\n%{http_code}\n' localhost:3142/api/health
   curl -sS localhost:3142/ | grep -o '<title>[^<]*</title>'
   pkill -f 'next dev -p 314[2]'
   ```

4. Expected: `{"status":"ok","works":10000}` with `200`, then `<title>Verso — log the art you see</title>`. A `503` with `"status":"degraded"` means step 2 was skipped.

To check a signed-in flow in a browser, sign in as `priya` with password `verso-demo` (created by `db:demo`). `npm run metrics` prints the V0/V1 gates and the catalogue guardrail against the same database and exits non-zero if one fails.

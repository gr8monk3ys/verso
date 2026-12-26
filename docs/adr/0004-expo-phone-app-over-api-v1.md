---
status: accepted
date: 2026-12-25
---

# Build the phone app with Expo in `mobile/`, over `/api/v1`

The plan of 2026-12-22 chose an Expo app for iPhone and Android on a versioned JSON API. This records why, and how the phone holds what it logs.

The promise is that a painting logged in a basement with no signal is still there tomorrow and arrives once. Four ways were compared:

| | Keeps a log offline | Camera and stores | Duplicate code |
|---|---|---|---|
| The web app as it is (PWA) | Yes, but iOS may clear a site's storage, and there is no store listing | Camera yes, stores no | None |
| A web wrapper (Capacitor) | Needs a native store underneath and a second start-up path, because the pages are rendered on the server | App Review guideline 4.2 refuses a repackaged website | Little |
| **Expo (React Native)** | SQLite and files in the app's own storage | Yes | Screens twice; rules, search and formatting shared |
| Swift and Kotlin | Yes | Yes | Everything three times |

Expo is the only one that keeps the promise, can be listed, and is written once for both phones. It imports the web app's pure modules (`src/lib/offline/search.mjs`, `src/lib/format.ts`) straight from `src/lib`; every rule about what a Sighting may be stays on the server.

A phone signs in with the same handle and password. Its bearer token is the id of an ordinary row in `sessions`, so `currentUser()` accepts either the cookie or the token, and no table changes.

## Consequences

- `/api/v1` is a promise to phones that have not updated. Add fields and routes; never rename, remove or tighten one. A change that must break goes in `/api/v2`.
- The phone writes to SQLite before it says "Logged", and sends later. A create is frozen at its first attempt, and the server answers a replay with the row it already has, unchanged.
- Later edits carry the value the phone started from. The server applies a field only if nobody else changed it, and otherwise says so and the member chooses. Nothing written is overwritten silently.
- `mobile/` has its own `package.json`, lockfile and React version. The root type check, Docker image and lint leave it out; its own workflow checks it.
- Screens are files under `mobile/src/app`, by `expo-router`, with the web's own paths, so an alert's link opens the same place on both. (Three tabs and a few sheets did without it until the social screens arrived.)
- The diary never needs signal. Every other screen does: it shows what it last showed and says when it could not ask again.

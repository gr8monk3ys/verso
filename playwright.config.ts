import { defineConfig, devices } from "@playwright/test";
import { BACKUP_TOKEN, MAIL_PORT, STRIPE_PORT } from "./e2e/helpers";

// Runs against a production build: the service worker, the Secure session
// cookie and the production CSP only exist under `next start`.
// Not 3000 or 3100: other repos on the same machine serve there, and a reused
// foreign server fails every test in a confusing way.
const PORT = Number(process.env.E2E_PORT ?? 3187);
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["github"], ["list"]] : [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    // The browser reaches this machine and nothing else. The catalogue's
    // pictures live on the museums' servers: their bad minute is not our
    // failure, and a test run is no reason to load them.
    launchOptions: { args: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"] },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /(phone|look)\.spec\.ts$/ },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /phone\.spec\.ts$/ },
    {
      name: "look-desktop",
      use: { ...devices["Desktop Chrome"], launchOptions: { args: [] } },
      testMatch: /look\.spec\.ts$/,
    },
    {
      name: "look-phone",
      use: { ...devices["Pixel 7"], launchOptions: { args: [] } },
      testMatch: /look\.spec\.ts$/,
    },
  ],
  webServer: [
    {
      command: "node e2e/mail-listener.mjs",
      url: `http://localhost:${MAIL_PORT}/`,
      reuseExistingServer: !process.env.CI,
      env: { MAIL_PORT: String(MAIL_PORT) },
    },
    {
      command: "node e2e/stripe-stand-in.mjs",
      url: `http://localhost:${STRIPE_PORT}/v1/prices/ready`,
      reuseExistingServer: !process.env.CI,
      env: {
        STRIPE_PORT: String(STRIPE_PORT),
        STRIPE_WEBHOOK: `${baseURL}/api/stripe`,
        STRIPE_WEBHOOK_SECRET: "whsec_e2e",
      },
    },
    {
      command: "npm run e2e:server",
      url: `${baseURL}/api/health`,
      reuseExistingServer: !process.env.CI,
      // Seed, demo data and a production build: about 100s on an idle machine,
      // several times that on a busy one or a small CI runner.
      timeout: 900_000,
      // Its own database and media directory, rebuilt on every start, so a run
      // never touches data/pgdata.
      env: {
        PORT: String(PORT),
        VERSO_PGLITE_PATH: "data/e2e/pgdata",
        VERSO_MEDIA_DIR: "data/e2e/media",
        VERSO_BASE_URL: baseURL,
        // Mail goes to e2e/mail-listener.mjs, where the specs read it back.
        VERSO_MAIL: "webhook",
        VERSO_MAIL_WEBHOOK: `http://localhost:${MAIL_PORT}/`,
        VERSO_BACKUP_TOKEN: BACKUP_TOKEN,
        // Payments go to e2e/stripe-stand-in.mjs. No key here is a real one.
        STRIPE_SECRET_KEY: "sk_test_e2e",
        STRIPE_PRICE_ID: "price_e2e",
        STRIPE_WEBHOOK_SECRET: "whsec_e2e",
        VERSO_STRIPE_URL: `http://localhost:${STRIPE_PORT}`,
      },
    },
  ],
});

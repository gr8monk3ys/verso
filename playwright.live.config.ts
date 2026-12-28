import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.VERSO_LIVE_URL;
if (!baseURL) throw new Error("Set VERSO_LIVE_URL to the site to check, like https://verso.example");

/** The one journey that is safe on a real site, against that site. */
export default defineConfig({
  testDir: "e2e",
  testMatch: /live\.spec\.ts$/,
  reporter: process.env.CI ? [["github"], ["list"]] : [["list"]],
  use: { baseURL, trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

/** The newest of a native module is often too new for this Expo, and only a native build says so. */
test("every native module installed is the version this Expo was built with", () => {
  const wanted = read("../node_modules/expo/bundledNativeModules.json") as Record<string, string>;
  const { packages } = read("../package-lock.json") as { packages: Record<string, { version: string }> };
  const minor = (version: string) => version.replace(/^[~^]/, "").split(".").slice(0, 2).join(".");
  const wrong = Object.entries(wanted)
    .map(([name, range]) => ({ name, range, version: packages[`node_modules/${name}`]?.version }))
    .filter(({ range, version }) => version && (/^[~^]/.test(range) ? minor(version) !== minor(range) : version !== range))
    .map(({ name, range, version }) => `${name} is ${version}, and Expo wants ${range}: put that in package.json`);
  assert.deepEqual(wrong, []);
});

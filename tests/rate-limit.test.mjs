import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase } from "../src/lib/db/driver.mjs";
import { checkRateLimit, proxiedClientAddress } from "../src/lib/rate-limit.mjs";
import { testDb } from "./helpers.mjs";

const SCHEMA = readFileSync(path.join("src", "lib", "db", "schema.sql"), "utf8");

test("a limit that was hit is still hit after the database is closed and reopened", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "verso-rate-limit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const open = async () => {
    const db = await openDatabase(dir);
    await db.exec(SCHEMA);
    return db;
  };

  const first = await open();
  for (let i = 0; i < 3; i++) assert.ok((await checkRateLimit(first, "signin:priya", { max: 3 })).ok);
  assert.equal((await checkRateLimit(first, "signin:priya", { max: 3 })).ok, false);
  await first.close();

  const second = await open();
  t.after(() => second.close());
  const again = await checkRateLimit(second, "signin:priya", { max: 3 });
  assert.equal(again.ok, false, "a restart must not hand out a fresh allowance");
  assert.ok(again.retryAfterMs > 0);
});

test("attempts arriving together are admitted exactly up to the limit", async () => {
  const db = await testDb();
  const max = 10;
  const results = await Promise.all(
    Array.from({ length: max + 5 }, () => checkRateLimit(db, "signin:tom", { max })),
  );
  assert.equal(results.filter((result) => result.ok).length, max);
});

test("windows that have closed are dropped, so the table does not grow with every key ever tried", async () => {
  const db = await testDb();
  const start = Date.now();
  for (let i = 0; i < 50; i++) await checkRateLimit(db, `signin:guess-${i}`, { now: start });
  await checkRateLimit(db, "signin:later", { now: start + 16 * 60 * 1000 });
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM rate_limits").get();
  assert.equal(n, 1);
});

test("a key far longer than an index entry may be is still counted", async () => {
  const db = await testDb();
  const key = `signin:${"a".repeat(20_000)}`;
  assert.ok((await checkRateLimit(db, key, { max: 1 })).ok);
  assert.equal((await checkRateLimit(db, key, { max: 1 })).ok, false);
});

test("behind a proxy, the client is the last address in the forwarded list", () => {
  assert.equal(proxiedClientAddress("203.0.113.9"), "203.0.113.9");
  // Everything before the last entry is whatever the client chose to send.
  assert.equal(proxiedClientAddress("1.1.1.1, 198.51.100.4,  203.0.113.9 "), "203.0.113.9");
  assert.equal(proxiedClientAddress(null), null);
  assert.equal(proxiedClientAddress(""), null);
});

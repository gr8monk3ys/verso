import test from "node:test";
import assert from "node:assert/strict";
import { demoAccounts } from "../src/lib/auth/demo.mjs";
import { addUser, testDb } from "./helpers.mjs";

/** A member as registerUser leaves one: their own address, and no dataset marker. */
async function member(db, handle, email) {
  const id = await addUser(db, handle);
  await db.prepare("UPDATE users SET email = ? WHERE id = ?").run(email, id);
}

/** What `npm run db:demo` leaves behind (scripts/lib/demo.mjs and scripts/db.mjs). */
async function seedDemo(db, ...handles) {
  for (const handle of handles) await member(db, handle, `${handle}@example.test`);
  await db.prepare("INSERT INTO meta (key, value) VALUES ('dataset', 'demo')").run();
}

const handles = async (db) => (await demoAccounts((sql) => db.prepare(sql).all())).map((user) => user.handle);

/** Runs `fn` with NODE_ENV as `next build` and `next start` set it. */
async function inProduction(fn) {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  }
}

test("members are never offered as demo accounts", async () => {
  const db = await testDb();
  await member(db, "margot", "margot@posteo.net");
  await member(db, "dkim", null);
  assert.deepEqual(await handles(db), []);
});

test("the seeded accounts are offered, and members who joined that database are not", async () => {
  const db = await testDb();
  await member(db, "margot", "margot@posteo.net");
  await seedDemo(db, "priya", "tom");
  await member(db, "dkim", null);
  assert.deepEqual(await handles(db), ["priya", "tom"]);
});

test("an address like the seed's is not enough without the seed", async () => {
  const db = await testDb();
  await member(db, "margot", "margot@example.test");
  assert.deepEqual(await handles(db), []);
});

test("production offers nobody, even on a seeded database", async () => {
  const db = await testDb();
  await seedDemo(db, "priya", "tom");
  assert.deepEqual(await inProduction(() => handles(db)), []);
});

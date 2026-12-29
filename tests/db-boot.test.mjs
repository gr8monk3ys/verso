import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { insertMany, takeIds, updateMany } from "../src/lib/db/bulk.mjs";
import { openDatabase, prepareDatabase, serverAddress } from "../src/lib/db/driver.mjs";
import { addUser, testDb } from "./helpers.mjs";

const SCHEMA = readFileSync(path.join("src", "lib", "db", "schema.sql"), "utf8");

test("a local database has planner statistics once it is prepared", async () => {
  const db = await openDatabase(":memory:");
  await prepareDatabase(db, ":memory:", SCHEMA);
  // -1 is Postgres for "never analysed", which plans every join as one row per table.
  const row = await db.prepare("SELECT reltuples FROM pg_class WHERE relname = 'sightings'").get();
  assert.notEqual(row.reltuples, -1);
});

const handles = async (db) => (await db.prepare("SELECT handle FROM users ORDER BY handle").all()).map((u) => u.handle);

test("a transaction that fails takes back what was written on the outer handle too", async () => {
  const db = await testDb();
  await assert.rejects(
    db.transaction(async (tx) => {
      await addUser(tx, "ada");
      await addUser(db, "bo");
      assert.deepEqual(await handles(db), ["ada", "bo"], "inside, both writes are seen");
      throw new Error("no");
    }),
    /no/,
  );
  assert.deepEqual(await handles(db), []);
});

test("a write made elsewhere while a transaction runs is not taken back with it", async () => {
  const db = await testDb();
  const go = Promise.withResolvers();
  const started = Promise.withResolvers();
  const failing = db.transaction(async (tx) => {
    await addUser(tx, "ada");
    started.resolve();
    await go.promise;
    throw new Error("no");
  });
  await started.promise;
  const elsewhere = addUser(db, "bo");
  go.resolve();
  await assert.rejects(failing, /no/);
  await elsewhere;
  assert.deepEqual(await handles(db), ["bo"]);
});

test("a transaction inside a transaction is part of it", async () => {
  const db = await testDb();
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.transaction((inner) => addUser(inner, "ada"));
      throw new Error("no");
    }),
    /no/,
  );
  assert.deepEqual(await handles(db), []);
});

test("rows written in bulk arrive whole and in order, more than one statement's worth", async () => {
  const db = await testDb();
  const ids = await takeIds(db, "venues", 4500);
  const rows = ids.map((id, at) => ({
    id, slug: `v${at}`, name: `L'Étage "${at}" ?`, city: "Paris", country: "France", lat: at % 2 ? 48.5 : null,
  }));
  await insertMany(db, "venues", rows);
  await insertMany(db, "venues", [], "ON CONFLICT DO NOTHING");
  const select = "SELECT id, slug, name, city, country, lat FROM venues ORDER BY id";
  assert.deepEqual(await db.prepare(select).all(), rows);

  await updateMany(db, "venues", [{ id: ids[7], city: "Lyon" }], "city = new.city");
  assert.deepEqual(
    await db.prepare("SELECT slug FROM venues WHERE city = 'Lyon'").all(),
    [{ slug: "v7" }],
  );
});

if (process.env.VERSO_TEST_SERVER) {
  test("instances that start together on a new server set it up once, and later ones leave it alone", async () => {
    const server = process.env.VERSO_TEST_SERVER;
    const name = `verso_boot_${process.pid}`;
    const url = Object.assign(new URL(server), { pathname: `/${name}` }).href;
    const admin = await openDatabase(server);
    await admin.exec(`CREATE DATABASE ${name}`);
    const instances = await Promise.all(Array.from({ length: 6 }, () => openDatabase(url)));
    try {
      await Promise.all(instances.map((db) => prepareDatabase(db, url, SCHEMA)));
      const [db, visitor] = instances;
      await addUser(db, "ada");

      // Someone reading a table would hold up a schema that is applied again, and everyone after it.
      await visitor.transaction(async (tx) => {
        await tx.prepare("SELECT 1 FROM comments").all();
        await db.exec("SET lock_timeout = '500ms'");
        await prepareDatabase(db, url, SCHEMA);
      });
      assert.deepEqual(await handles(db), ["ada"]);
    } finally {
      await Promise.all(instances.map((db) => db.close()));
      await admin.exec(`DROP DATABASE ${name}`);
      await admin.close();
    }
  });
}

test("a server address keeps its strict certificate check, spelled the way pg will go on reading it", () => {
  const strict = "postgres://u:p@db.example/verso?sslmode=verify-full";
  assert.equal(serverAddress("postgres://u:p@db.example/verso?sslmode=require"), strict);
  assert.equal(serverAddress(strict), strict);
  assert.equal(
    serverAddress("postgres://u:p@db.example/verso?channel_binding=require&sslmode=require"),
    "postgres://u:p@db.example/verso?channel_binding=require&sslmode=verify-full",
  );
  assert.equal(serverAddress("postgres://localhost/verso"), "postgres://localhost/verso");
});

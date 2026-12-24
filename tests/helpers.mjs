import { readFileSync } from "node:fs";
import path from "node:path";
import { after, afterEach } from "node:test";
import { openDatabase, prepareDatabase } from "../src/lib/db/driver.mjs";

const SCHEMA = readFileSync(path.join("src", "lib", "db", "schema.sql"), "utf8");

let empty;
const open = new Set();

// Closed as each test ends: a store loaded from a dump holds a timer that
// keeps the process alive, and a file's worth of open ones runs out of memory.
afterEach(() => Promise.all([...open].map((db) => db.close())));

/** An empty store with the schema applied, made once per test file. */
async function emptyStore() {
  const db = await openDatabase(":memory:");
  await db.exec(SCHEMA);
  const store = await db.dump();
  await db.close();
  return store;
}

/**
 * The same on a Postgres server, which is what production runs on: set
 * VERSO_TEST_SERVER to a connection string whose user may create databases.
 * Every test gets a database of its own, copied from an empty one.
 */
const SERVER = process.env.VERSO_TEST_SERVER;
const TEMPLATE = `verso_test_${process.pid}`;
let template;
let made = 0;

const databaseUrl = (name) => Object.assign(new URL(SERVER), { pathname: `/${name}` }).href;

async function onServer(...statements) {
  const db = await openDatabase(SERVER);
  for (const statement of statements) await db.exec(statement);
  await db.close();
}

async function serverDb() {
  template ??= (async () => {
    await onServer(`CREATE DATABASE ${TEMPLATE}`);
    const db = await openDatabase(databaseUrl(TEMPLATE));
    await prepareDatabase(db, SERVER, SCHEMA);
    await db.close();
  })();
  await template;
  const name = `${TEMPLATE}_${made++}`;
  await onServer(`CREATE DATABASE ${name} TEMPLATE ${TEMPLATE}`);
  const db = await openDatabase(databaseUrl(name));
  const close = db.close;
  db.close = async () => {
    await close();
    await onServer(`DROP DATABASE ${name}`);
  };
  return db;
}

if (SERVER) after(() => template && onServer(`DROP DATABASE ${TEMPLATE}`));

/**
 * A fresh in-memory Postgres (PGlite) with the real schema, on the prod driver.
 * Each test gets its own copy of the empty store: loading one takes a quarter
 * of the time that starting Postgres and applying the schema does.
 */
export async function testDb() {
  empty ??= SERVER ? undefined : emptyStore();
  const db = SERVER ? await serverDb() : await openDatabase(":memory:", { restoreFrom: await empty });
  const close = db.close;
  db.close = async () => {
    if (open.delete(db)) await close();
  };
  open.add(db);
  return db;
}

export async function addUser(db, handle, extra = {}) {
  const row = await db
    .prepare(
      `INSERT INTO users (handle, display_name, password_hash, home_city, is_private, created_at)
       VALUES (?,?,?,?,?, COALESCE(?, to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')))
       RETURNING id`,
    )
    .get(
      handle,
      extra.displayName ?? handle,
      "x",
      extra.homeCity ?? "New York",
      extra.isPrivate ? 1 : 0,
      extra.createdAt ?? null,
    );
  return row.id;
}

export async function addVenue(db, slug, extra = {}) {
  const row = await db
    .prepare("INSERT INTO venues (slug, name, city, country) VALUES (?,?,?,?) RETURNING id")
    .get(slug, extra.name ?? slug, extra.city ?? "New York", extra.country ?? "United States");
  return row.id;
}

export async function addWork(db, slug, extra = {}) {
  const row = await db
    .prepare(
      `INSERT INTO works (slug, title, artist_display, date_begin, home_venue_id, wikidata_qid,
                          catalogue_status)
       VALUES (?,?,?,?,?,?,?) RETURNING id`,
    )
    .get(
      slug,
      extra.title ?? slug,
      extra.artist ?? "",
      extra.year ?? null,
      extra.venueId ?? null,
      extra.qid ?? null,
      extra.status ?? "unreconciled",
    );
  const id = row.id;
  if (extra.accession) {
    await db
      .prepare("INSERT INTO work_identifiers (work_id, scheme, value) VALUES (?, 'met_accession', ?)")
      .run(id, extra.accession);
  }
  return id;
}

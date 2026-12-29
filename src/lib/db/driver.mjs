/**
 * The database driver, in one place.
 *
 * Postgres, two backends behind one async interface:
 *   A Postgres server (pg)              when DATABASE_URL is set: Neon in
 *         production, or any other server.
 *   PGlite (in-process Postgres, WASM)  otherwise: tests, local dev, and
 *         the scripts. A file path persists; ":memory:" does not.
 *
 * Verso began on synchronous SQLite (node:sqlite, then libsql). Postgres has no
 * synchronous serverless driver, so the query layer is async — `await db.get()`
 * rather than `db.prepare().get()`. To keep the 130-odd call sites textually
 * close, `prepare(sql)` still returns an object with get/all/run that take
 * positional args; only the `await` is new. Placeholders stay `?` in the SQL and
 * are rewritten to Postgres `$1,$2,…` here.
 *
 * Two Postgres return-type quirks are corrected centrally, because getting them
 * wrong is silent: COUNT()/SUM() come back as bigint and AVG() as numeric, both
 * of which the drivers hand over as *strings*. The whole app expects numbers
 * (`avg.toFixed(1)`, `count >= 2`), so int8 and numeric are parsed to Number —
 * safe at this scale, and there are no wide-integer or exact-decimal columns.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

/** Convert `?` placeholders to Postgres `$1,$2,…`, in order. */
function toPositional(sql) {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
}

/** COUNT/SUM (int8, oid 20) and AVG (numeric, oid 1700) → Number, not string. */
const NUMBER_PARSERS = { 20: Number, 1700: Number };

/** Is this a remote Postgres connection string rather than a local PGlite path? */
export function isRemoteUrl(target) {
  return /^(postgres|postgresql):\/\//.test(String(target ?? ""));
}

/**
 * A statement-shaped shim over an async query function, so call sites keep the
 * `db.prepare(sql).get(a, b)` shape and only add `await`.
 */
function statement(query, sql) {
  const positional = toPositional(sql);
  return {
    async get(...params) {
      const rows = await query(positional, params);
      return rows[0];
    },
    async all(...params) {
      return query(positional, params);
    },
    async run(...params) {
      // node:sqlite/better-sqlite3 returned { changes, lastInsertRowid }. There
      // is no lastInsertRowid in Postgres — callers that need the new id use
      // `RETURNING id` and read it off .get()/.all() instead.
      const rows = await query(positional, params, { wantCount: true });
      return { changes: rows.__count ?? rows.length ?? 0, rows };
    },
  };
}

/**
 * The adapter surface over one backend. `query` and `exec` run on whatever
 * connection they are given, and `begin` runs a callback in a transaction and
 * hands it that connection.
 *
 * Every statement made while a transaction's callback runs belongs to that
 * transaction, whichever handle it is made on. On a server the other choice is
 * another connection of the pool: those writes would stay when the rest is
 * rolled back, and would not see what the transaction has written so far.
 */
function adapter({ outside, query, exec, begin, close }) {
  const inside = new AsyncLocalStorage();
  const on = () => inside.getStore() ?? outside;
  const run = async (sql, params, opts) => {
    const result = await query(on(), sql, params);
    const rows = result.rows ?? [];
    if (opts?.wantCount) rows.__count = result.rowCount ?? rows.length;
    return rows;
  };
  const db = {
    prepare: (sql) => statement(run, sql),
    exec: async (sql) => void (await exec(on(), sql)),
    transaction: (fn) =>
      inside.getStore() ? fn(db) : begin((connection) => inside.run(connection, () => fn(db))),
    close,
  };
  return db;
}

const openHere = new Set();

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists and belongs to someone else.
    return error.code === "EPERM";
  }
}

/**
 * PGlite does not stop a second opener of a store that is already open, and
 * two writers corrupt it. A pid file beside the directory does.
 *
 * shortcut: a pid means something on one machine only, and a crashed holder's pid can be reused; two containers sharing a volume both pass, so give each store one host.
 *
 * @param {string} target
 * @returns {() => void} release
 */
function lockStore(target) {
  const store = path.resolve(target);
  const file = `${store}.lock`;
  const refuse = (holder) =>
    Object.assign(
      new Error(
        `${target} is open in process ${holder}, and a local store can be open in one process only. ` +
          `Stop that process first. To back up while the app runs, set VERSO_BACKUP_TOKEN for both ` +
          `the app and the backup, and the backup asks the app for the snapshot. ` +
          `(If process ${holder} is not Verso, a crashed one left ${file} behind: delete it.)`,
      ),
      { code: "VERSO_STORE_LOCKED" },
    );
  if (openHere.has(store)) throw refuse(process.pid);

  mkdirSync(path.dirname(file), { recursive: true });
  for (;;) {
    try {
      writeFileSync(file, String(process.pid), { flag: "wx" });
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    // Our own pid in a file we do not hold is an earlier process that had the
    // same number, which is every restart of a container.
    const holder = Number(readFileSync(file, "utf8"));
    if (holder > 0 && holder !== process.pid && isRunning(holder)) throw refuse(holder);
    rmSync(file, { force: true });
  }
  openHere.add(store);
  const release = () => {
    openHere.delete(store);
    rmSync(file, { force: true });
    process.off("exit", release);
  };
  // A script that ends without closing still gives the store back.
  process.on("exit", release);
  return release;
}

async function openPglite(target, { restoreFrom } = {}) {
  const inMemory = target === ":memory:";
  const release = inMemory ? () => {} : lockStore(target);
  let pg;
  try {
    const options = restoreFrom ? { loadDataDir: new Blob([restoreFrom]) } : {};
    if (restoreFrom && !inMemory) rmSync(target, { recursive: true, force: true });
    pg = inMemory ? new PGlite(options) : new PGlite(target, options);
    await pg.waitReady;
  } catch (error) {
    release();
    throw error;
  }
  const base = adapter({
    outside: pg,
    query: async (connection, sql, params) => {
      const result = await connection.query(sql, params, { parsers: NUMBER_PARSERS });
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
    exec: (connection, sql) => connection.exec(sql),
    // PGlite has one connection: its own transaction() keeps everyone else's statements out until it ends.
    begin: (fn) => pg.transaction(fn),
    close: async () => {
      await pg.close();
      release();
    },
  });
  // The whole store as one gzipped tarball, as of this instant: PGlite takes it
  // between statements, and work not yet committed is not in what loads back.
  // shortcut: the tarball is built in memory; past a few hundred MB move a one-box deploy to a Postgres server and pg_dump.
  base.dump = async () => Buffer.from(await (await pg.dumpDataDir("gzip")).arrayBuffer());
  return base;
}

/**
 * Neon hands out `sslmode=require`. pg reads that as verify-full today, warns
 * about it in the error log on every cold start, and will check less in its next
 * major version. So ask for verify-full by name.
 */
export function serverAddress(target) {
  return target.replace(/([?&]sslmode=)require(?=&|$)/, "$1verify-full");
}

async function openServer(target) {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({
    connectionString: serverAddress(target),
    max: 10,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 10_000,
    types: { getTypeParser: (oid, format) => NUMBER_PARSERS[oid] ?? pg.types.getTypeParser(oid, format) },
  });
  // A server that restarts, or a Neon database that goes to sleep, drops idle
  // connections. The pool replaces them; without a listener Node would exit.
  pool.on("error", (error) => console.error("[db] idle connection lost:", error.message));
  if (process.env.VERCEL) {
    const { attachDatabasePool } = await import("@vercel/functions");
    attachDatabasePool(pool);
  }

  return adapter({
    outside: pool,
    query: (connection, sql, params) => connection.query(sql, params),
    exec: (connection, sql) => connection.query(sql),
    begin: async (fn) => {
      const client = await pool.connect();
      let broken;
      try {
        await client.query("BEGIN");
        const out = await fn(client);
        await client.query("COMMIT");
        return out;
      } catch (error) {
        await client.query("ROLLBACK").catch((lost) => (broken = lost));
        throw error;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  });
}

/**
 * Apply the schema, which is idempotent.
 *
 * A server is asked first whether it already has this very schema, because
 * every new instance of a serverless deployment opens the database again: the
 * full file takes locks that wait for, and block, the people using the site,
 * and two instances creating the same table at once is an error in Postgres.
 *
 * A local store has no autovacuum, so nothing else ever gathers planner
 * statistics and every join is planned as if each table held one row.
 *
 * @param {any} db
 * @param {string} target what the database was opened with
 * @param {string} schema the contents of schema.sql
 */
export async function prepareDatabase(db, target, schema) {
  if (!isRemoteUrl(target)) {
    await db.exec(schema);
    // shortcut: statistics are as of boot; re-run on a timer if a one-box server stays up for months while the data grows.
    await db.exec("ANALYZE");
    return;
  }
  const version = createHash("sha256").update(schema).digest("hex");
  const applied = async () => {
    const { meta } = await db.prepare("SELECT to_regclass('meta') IS NOT NULL AS meta").get();
    if (!meta) return false;
    return (await db.prepare("SELECT value FROM meta WHERE key = 'schema'").get())?.value === version;
  };
  if (await applied()) return;
  await db.transaction(async (tx) => {
    await tx.exec("SELECT pg_advisory_xact_lock(hashtext('verso-schema'))");
    if (await applied()) return;
    await tx.exec(schema);
    await tx
      .prepare(
        "INSERT INTO meta (key, value) VALUES ('schema', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      )
      .run(version);
  });
}

/**
 * @param {string} target a Postgres connection string (remote) or a PGlite path
 *   / ":memory:" (local).
 * @param {{restoreFrom?: Uint8Array}} [options] local only: replace whatever
 *   is at `target` with this `dump()` before opening it.
 * @returns {Promise<object>} the async database adapter
 */
export function openDatabase(target, options) {
  return isRemoteUrl(target) ? openServer(target) : openPglite(target, options);
}

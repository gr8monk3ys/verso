/**
 * The database driver, in one place.
 *
 * Postgres, two backends behind one async interface:
 *   Neon  (@neondatabase/serverless Pool)  when DATABASE_URL is set — the
 *         serverless/production path.
 *   PGlite (in-process Postgres, WASM)      otherwise — tests, local dev, and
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

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

let NeonPool = null;
let neonTypes = null;

/** Convert `?` placeholders to Postgres `$1,$2,…`, in order. */
function toPositional(sql) {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
}

/** COUNT/SUM (int8, oid 20) and AVG (numeric, oid 1700) → Number, not string. */
function installNumberParsers(types) {
  types.setTypeParser(20, (value) => (value == null ? null : Number(value)));
  types.setTypeParser(1700, (value) => (value == null ? null : Number(value)));
}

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

/** Wrap a low-level {rows, rowCount} query into the adapter surface. */
function adapter(runQuery, { exec, transaction, close } = {}) {
  const query = async (sql, params, opts) => {
    const result = await runQuery(sql, params);
    const rows = result.rows ?? [];
    if (opts?.wantCount) rows.__count = result.rowCount ?? rows.length;
    return rows;
  };
  return {
    prepare: (sql) => statement(query, sql),
    exec: exec ?? (async (sql) => void (await runQuery(sql, []))),
    transaction,
    close: close ?? (async () => {}),
    _query: query,
  };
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
  // PGlite parses int8 already but hands numeric back as a string; align both.
  pg.runtimeParsers?.set?.(1700, (value) => Number(value));

  const runQuery = async (sql, params) => {
    const result = await pg.query(sql, params, {
      parsers: { 20: (v) => Number(v), 1700: (v) => Number(v) },
    });
    return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
  };

  const base = adapter(runQuery, {
    exec: async (sql) => void (await pg.exec(sql)),
    close: async () => {
      await pg.close();
      release();
    },
    transaction: async (fn) => {
      // PGlite runs one statement at a time; a plain BEGIN/COMMIT around the
      // callback gives us an interactive transaction on the same connection.
      await pg.exec("BEGIN");
      try {
        const out = await fn(base);
        await pg.exec("COMMIT");
        return out;
      } catch (error) {
        await pg.exec("ROLLBACK");
        throw error;
      }
    },
  });
  // The whole store as one gzipped tarball, as of this instant: PGlite takes it
  // between statements, and work not yet committed is not in what loads back.
  // shortcut: the tarball is built in memory; past a few hundred MB move a one-box deploy to a Postgres server and pg_dump.
  base.dump = async () => Buffer.from(await (await pg.dumpDataDir("gzip")).arrayBuffer());
  return base;
}

async function openNeon(target) {
  if (!NeonPool) {
    const mod = await import("@neondatabase/serverless");
    NeonPool = mod.Pool;
    neonTypes = mod.types;
    installNumberParsers(neonTypes);
  }
  const pool = new NeonPool({ connectionString: target });

  const runQuery = async (sql, params) => {
    const result = await pool.query(sql, params);
    return { rows: result.rows, rowCount: result.rowCount };
  };

  const base = adapter(runQuery, {
    exec: async (sql) => void (await pool.query(sql)),
    close: async () => pool.end(),
    transaction: async (fn) => {
      const client = await pool.connect();
      // A dedicated client for the life of the transaction; the pool driver
      // cannot interleave BEGIN/COMMIT across borrowed connections otherwise.
      const txQuery = async (sql, params, opts) => {
        const result = await client.query(sql, params);
        const rows = result.rows ?? [];
        if (opts?.wantCount) rows.__count = result.rowCount ?? rows.length;
        return rows;
      };
      const tx = {
        prepare: (sql) => statement(txQuery, sql),
        exec: async (sql) => void (await client.query(sql)),
      };
      try {
        await client.query("BEGIN");
        const out = await fn(tx);
        await client.query("COMMIT");
        return out;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  });
  return base;
}

/**
 * Apply the schema, which is idempotent, then gather planner statistics on a
 * local store. PGlite has no autovacuum, so nothing else ever gathers them and
 * every join is planned as if each table held one row. Managed Postgres
 * analyses itself.
 *
 * @param {{exec: (sql: string) => Promise<unknown>}} db
 * @param {string} target what the database was opened with
 * @param {string} schema the contents of schema.sql
 */
export async function prepareDatabase(db, target, schema) {
  await db.exec(schema);
  // shortcut: statistics are as of boot; re-run on a timer if a one-box server stays up for months while the data grows.
  if (!isRemoteUrl(target)) await db.exec("ANALYZE");
}

/**
 * @param {string} target a Postgres connection string (remote) or a PGlite path
 *   / ":memory:" (local).
 * @param {{restoreFrom?: Uint8Array}} [options] local only: replace whatever
 *   is at `target` with this `dump()` before opening it.
 * @returns {Promise<object>} the async database adapter
 */
export function openDatabase(target, options) {
  return isRemoteUrl(target) ? openNeon(target) : openPglite(target, options);
}

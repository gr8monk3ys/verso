import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { openDatabase } from "../src/lib/db/driver.mjs";
import { createBackup, restoreBackup, verifyBackup } from "../scripts/lib/backup.mjs";
import { addUser } from "./helpers.mjs";

const run = promisify(execFile);
const SCHEMA = readFileSync(new URL("../src/lib/db/schema.sql", import.meta.url), "utf8");

/** A scratch directory holding a store with the real schema and `users` people in it. */
async function scratchStore(t, users = 3) {
  const root = await mkdtemp(path.join(tmpdir(), "verso-backup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dbPath = path.join(root, "pgdata");
  const db = await openDatabase(dbPath);
  await db.exec(SCHEMA);
  for (let i = 0; i < users; i++) await addUser(db, `person${i}`);
  return { root, dbPath, db };
}

test("a store that is open cannot be opened a second time", async (t) => {
  const { dbPath, db } = await scratchStore(t);
  await assert.rejects(openDatabase(dbPath), { code: "VERSO_STORE_LOCKED" });
  await db.close();

  const again = await openDatabase(dbPath);
  assert.equal((await again.prepare("SELECT COUNT(*) AS n FROM users").get()).n, 3);
  await again.close();
});

test("a lock left behind by a process that died does not keep the store shut", async (t) => {
  const { dbPath, db } = await scratchStore(t);
  await db.close();
  // No process has the first id: it is above the kernel's highest. The empty
  // file is a holder that died between creating the lock and writing to it.
  for (const left of ["4194999", ""]) {
    await writeFile(`${dbPath}.lock`, left);
    const reopened = await openDatabase(dbPath);
    await reopened.close();
  }
});

test("a process that exits without closing its store leaves no lock behind", async (t) => {
  const { dbPath, db } = await scratchStore(t);
  await db.close();

  const driver = new URL("../src/lib/db/driver.mjs", import.meta.url).href;
  await run(process.execPath, [
    "--input-type=module",
    "-e",
    `const { openDatabase } = await import(${JSON.stringify(driver)});
     await openDatabase(${JSON.stringify(dbPath)});
     process.exit(0);`,
  ]);

  assert.equal(existsSync(`${dbPath}.lock`), false);
});

test("a snapshot taken while pairs are being written restores with every pair whole", async (t) => {
  const { db } = await scratchStore(t, 0);
  await db.exec("CREATE TABLE pairs (pair INTEGER NOT NULL, half TEXT NOT NULL)");

  let snapshot;
  for (let pair = 0; pair < 40; pair++) {
    await db.transaction(async (tx) => {
      await tx.prepare("INSERT INTO pairs (pair, half) VALUES (?, 'left')").run(pair);
      // Taken between the two halves: the copy must not keep the left one alone.
      if (pair === 25) snapshot = await db.dump();
      await tx.prepare("INSERT INTO pairs (pair, half) VALUES (?, 'right')").run(pair);
    });
  }
  await db.close();

  const copy = await openDatabase(":memory:", { restoreFrom: snapshot });
  const rows = await copy
    .prepare("SELECT pair, COUNT(*) AS halves FROM pairs GROUP BY pair ORDER BY pair")
    .all();
  await copy.close();

  assert.equal(rows.length, 25, "the 25 pairs committed before the snapshot");
  assert.deepEqual([...new Set(rows.map((row) => row.halves))], [2]);
});

test("a backup restores into an empty place with the rows its manifest promised", async (t) => {
  const { root, dbPath, db } = await scratchStore(t);
  await db.close();

  const { dir, manifest } = await createBackup({ dbPath, outDir: path.join(root, "backups") });
  assert.equal(manifest.counts.users, 3);
  assert.equal((await verifyBackup(dir)).matches, true);

  const restored = path.join(root, "restored", "pgdata");
  const result = await restoreBackup({ backupDir: dir, dbPath: restored });
  assert.deepEqual(result.mismatched, []);
  assert.equal(result.counts.users, 3);

  const copy = await openDatabase(restored);
  assert.deepEqual(
    (await copy.prepare("SELECT handle FROM users ORDER BY handle").all()).map((row) => row.handle),
    ["person0", "person1", "person2"],
  );
  await copy.close();
});

test("a restore will not replace a store unless told to, and replaces all of it when told", async (t) => {
  const { root, dbPath, db } = await scratchStore(t);
  await db.close();
  const { dir } = await createBackup({ dbPath, outDir: path.join(root, "backups") });

  const later = await openDatabase(dbPath);
  await addUser(later, "arrived_after_the_backup");
  await later.close();

  await assert.rejects(restoreBackup({ backupDir: dir, dbPath }), /exists/);
  await restoreBackup({ backupDir: dir, dbPath, force: true });

  const copy = await openDatabase(dbPath);
  assert.equal((await copy.prepare("SELECT COUNT(*) AS n FROM users").get()).n, 3);
  await copy.close();
});

test("a snapshot that changed after its manifest was written is refused", async (t) => {
  const { root, dbPath, db } = await scratchStore(t);
  await db.close();
  const { dir, manifest } = await createBackup({ dbPath, outDir: path.join(root, "backups") });

  const file = path.join(dir, manifest.db.file);
  const bytes = await readFile(file);
  bytes[bytes.length - 20] ^= 0xff;
  await writeFile(file, bytes);

  assert.equal((await verifyBackup(dir)).matches, false);
  await assert.rejects(
    restoreBackup({ backupDir: dir, dbPath: path.join(root, "restored", "pgdata") }),
    /checksum mismatch/,
  );
});

test("a store the app holds open is backed up by asking the app", async (t) => {
  const { root, dbPath, db } = await scratchStore(t);
  t.after(() => db.close());
  const app = createServer(async (request, response) => {
    if (request.headers.authorization !== "Bearer the-right-token") return response.writeHead(404).end();
    response.end(await db.dump());
  });
  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
  t.after(() => app.close());
  const url = `http://127.0.0.1:${app.address().port}/api/backup`;
  const outDir = path.join(root, "backups");

  const { manifest } = await createBackup({ dbPath, outDir, app: { url, token: "the-right-token" } });
  assert.equal(manifest.counts.users, 3);

  await assert.rejects(
    createBackup({ dbPath, outDir, app: { url, token: "a-wrong-token" } }),
    /refused the snapshot \(404\)/,
  );
});

test("the backup command fails, and says why, when the store is open and it has no way to ask", async (t) => {
  const { root, dbPath, db } = await scratchStore(t);
  t.after(() => db.close());

  const failure = await run(process.execPath, ["scripts/backup.mjs", "--out", path.join(root, "backups")], {
    env: { PATH: process.env.PATH, VERSO_PGLITE_PATH: dbPath },
  }).then(
    () => null,
    (error) => error,
  );

  assert.ok(failure, "the command must not exit 0");
  assert.match(failure.stderr, new RegExp(`open in process ${process.pid}`));
  assert.match(failure.stderr, /VERSO_BACKUP_TOKEN/);
});

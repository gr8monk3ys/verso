import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { BACKUP_TOKEN, expect, test } from "./helpers";

const run = promisify(execFile);
const authorization = `Bearer ${BACKUP_TOKEN}`;

test("the snapshot route does not exist for anyone without the token, or arriving through a proxy", async ({
  request,
}) => {
  const attempts: Record<string, string>[] = [
    {},
    { authorization: "Bearer not-the-token" },
    { authorization, "x-forwarded-for": "203.0.113.9" },
    { authorization, "x-forwarded-for": "127.0.0.1, 203.0.113.9" },
  ];
  for (const headers of attempts) {
    expect((await request.get("/api/backup", { headers })).status(), JSON.stringify(headers)).toBe(404);
  }
});

test("a backup taken while the app is serving restores with the rows it promised", async () => {
  const scratch = await mkdtemp(path.join(tmpdir(), "verso-e2e-backup-"));
  try {
    // The app has the store open, so the command has to get the snapshot from it.
    const env = {
      ...process.env,
      PORT: String(process.env.E2E_PORT ?? 3187),
      VERSO_PGLITE_PATH: "data/e2e/pgdata",
      VERSO_MEDIA_DIR: "data/e2e/media",
      VERSO_BACKUP_DIR: path.join(scratch, "backups"),
      VERSO_BACKUP_TOKEN: BACKUP_TOKEN,
    };
    await run("node", ["scripts/backup.mjs"], { env });
    const drill = await run("node", ["scripts/restore.mjs", "--latest", "--into", path.join(scratch, "drill")], {
      env,
    });

    expect(drill.stdout).toContain("Row counts match the manifest.");
    expect(drill.stdout).toMatch(/sightings\s+[1-9]/);
    expect(drill.stdout).toMatch(/works\s+[1-9]/);

    const refused = await run("node", ["scripts/backup.mjs"], { env: { ...env, VERSO_BACKUP_TOKEN: "" } }).then(
      () => null,
      (error: { stderr: string }) => error.stderr,
    );
    expect(refused).toContain("is open in process");
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

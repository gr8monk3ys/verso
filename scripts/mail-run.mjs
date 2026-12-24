#!/usr/bin/env node
/**
 * One mail run on a one-box deployment: asks the running app to send what is
 * due (POST /api/mail). A script and not a curl line in the unit, because a
 * command line can be read by every user of the machine, and the token in it
 * also opens the backup.
 */
const response = await fetch(`http://127.0.0.1:${process.env.PORT ?? 3000}/api/mail`, {
  method: "POST",
  headers: { authorization: `Bearer ${process.env.VERSO_BACKUP_TOKEN ?? ""}` },
  signal: AbortSignal.timeout(300_000),
}).catch((error) => ({ ok: false, status: error.message, text: async () => "" }));
if (!response.ok) {
  console.error(`mail run failed: ${response.status}`);
  process.exit(1);
}
console.log(await response.text());

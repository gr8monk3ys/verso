/**
 * Who is mailed what, and when.
 *
 * Nothing here runs while a sighting, a like or a comment is being written.
 * Those leave a row in `notifications`; a run of sendAlerts or sendDigests,
 * started from outside (/api/mail), turns rows into messages. A slow or
 * broken mail provider therefore delays mail and nothing else.
 *
 * Every function takes an open database handle; the two that send also take
 * the function that hands a message off (`sendMail`), which answers whether it
 * was taken.
 */

import { randomBytes } from "node:crypto";
import { alertEmail, digestEmail } from "../mailer.mjs";

/** One run ends well inside the five minutes a hosted function gets (api/mail/route.ts); the next takes the rest. */
const PER_RUN = 300;

const NOW = "to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')";

/** What a member has asked to be mailed, and whether their address has agreed to it. */
export async function mailPreferences(db, userId) {
  const row = await db
    .prepare("SELECT alerts, digest, confirmed FROM mail_settings WHERE user_id = ?")
    .get(userId);
  return { alerts: Boolean(row?.alerts), digest: Boolean(row?.digest), confirmed: Boolean(row?.confirmed) };
}

/** What is in Alerts now is never mailed: mail starts from the moment it is asked for or agreed to. */
const startFromNow = (db, userId) =>
  db
    .prepare(
      `INSERT INTO mailed_notifications (notification_id)
       SELECT id FROM notifications WHERE user_id = ? ON CONFLICT DO NOTHING`,
    )
    .run(userId);

/**
 * Turn each kind of mail on or off. Turning one on starts from now, so the
 * first message is not a backlog and a summary turned on again does not wait
 * out the old week.
 *
 * Whoever is signed in can ask; only the address can agree. Returns the token
 * to send to the address in a confirmation link while mail is wanted and the
 * address has not confirmed, and null otherwise.
 *
 * @returns {Promise<string | null>}
 */
export async function setMailPreferences(db, userId, { alerts, digest }) {
  return db.transaction(async (tx) => {
    const before = await mailPreferences(tx, userId);
    const row = await tx
      .prepare(
        `INSERT INTO mail_settings (user_id, alerts, digest, token) VALUES (?,?,?,?)
         ON CONFLICT (user_id) DO UPDATE
           SET alerts = excluded.alerts, digest = excluded.digest,
               digest_at = CASE WHEN mail_settings.digest = 0 THEN NULL ELSE mail_settings.digest_at END
         RETURNING token, confirmed`,
      )
      .get(userId, alerts ? 1 : 0, digest ? 1 : 0, randomBytes(24).toString("base64url"));
    if ((alerts && !before.alerts) || (digest && !before.digest)) await startFromNow(tx, userId);
    return (alerts || digest) && !row.confirmed ? row.token : null;
  });
}

/**
 * The link in a confirmation message, pressed: mail may now be sent to this
 * address. False when the token is nobody's or its member no longer wants mail.
 */
export async function confirmMail(db, token) {
  return db.transaction(async (tx) => {
    const wanted = await tx
      .prepare("SELECT user_id, confirmed FROM mail_settings WHERE token = ? AND (alerts = 1 OR digest = 1)")
      .get(token);
    if (!wanted) return false;
    // Pressed a second time, it must not start over: that would drop what is waiting and send a second summary this week.
    if (wanted.confirmed) return true;
    await tx.prepare("UPDATE mail_settings SET confirmed = 1, digest_at = NULL WHERE user_id = ?").run(wanted.user_id);
    await startFromNow(tx, wanted.user_id);
    return true;
  });
}

/**
 * The link in a message: all mail off for whoever holds the token, until the
 * address confirms again. False when nobody holds it.
 */
export async function unsubscribe(db, token) {
  const rows = await db
    .prepare("UPDATE mail_settings SET alerts = 0, digest = 0, confirmed = 0 WHERE token = ? RETURNING user_id")
    .all(token);
  return rows.length > 0;
}

const release = (db, ids) =>
  db
    .prepare(`DELETE FROM mailed_notifications WHERE notification_id IN (${ids.map(() => "?").join(",")})`)
    .run(...ids);

/**
 * Mail each watchlist alert nobody has been mailed about yet, to members who
 * asked for alerts and have not already read it. Returns how many were sent.
 * A send that fails gives its claim back, so the next run tries again. A run
 * that dies between claiming and sending does not: better an alert that is
 * only in Alerts than one mailed twice.
 * shortcut: a message the provider refuses every time is offered again on every run until the member reads the alert, count attempts per notification once a real provider shows such refusals
 */
export async function sendAlerts(db, send, baseUrl) {
  const alerts = await db
    .prepare(
      `WITH claimed AS (
         INSERT INTO mailed_notifications (notification_id)
         SELECT n.id FROM notifications n
           JOIN mail_settings m ON m.user_id = n.user_id AND m.alerts = 1 AND m.confirmed = 1
           JOIN users u ON u.id = n.user_id AND u.email IS NOT NULL
          WHERE n.kind = 'watchlist_on_display' AND n.read_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM mailed_notifications d WHERE d.notification_id = n.id)
          ORDER BY n.id LIMIT ${PER_RUN}
         ON CONFLICT DO NOTHING
         RETURNING notification_id
       )
       SELECT n.id, n.body, n.href, u.email, m.token
         FROM claimed c
         JOIN notifications n ON n.id = c.notification_id
         JOIN users u ON u.id = n.user_id
         JOIN mail_settings m ON m.user_id = n.user_id
        ORDER BY n.id`,
    )
    .all();

  let sent = 0;
  for (const alert of alerts) {
    const mail = alertEmail({
      body: alert.body,
      url: `${baseUrl}${alert.href ?? "/notifications"}`,
      unsubscribe: `${baseUrl}/unsubscribe/${alert.token}`,
    });
    if (await send({ to: alert.email, ...mail })) sent++;
    else await release(db, [alert.id]);
  }
  return sent;
}

/**
 * Mail a summary of what is new in Alerts to members who asked for one: at
 * most one a week each, and none when there is nothing to say. Returns how
 * many were sent.
 */
export async function sendDigests(db, send, baseUrl) {
  const due = await db
    .prepare(
      `SELECT m.user_id, m.token, m.digest_at, u.email
         FROM mail_settings m JOIN users u ON u.id = m.user_id AND u.email IS NOT NULL
        WHERE m.digest = 1 AND m.confirmed = 1
          AND (m.digest_at IS NULL OR m.digest_at::timestamp <= (now() AT TIME ZONE 'utc') - interval '7 days')
        ORDER BY m.digest_at NULLS FIRST, m.user_id LIMIT ${PER_RUN}`,
    )
    .all();

  let sent = 0;
  for (const member of due) {
    // Take the week first: a second run that arrives meanwhile finds it taken.
    const mine = await db
      .prepare(
        `UPDATE mail_settings SET digest_at = ${NOW}
          WHERE user_id = ? AND digest = 1 AND confirmed = 1 AND digest_at IS NOT DISTINCT FROM ? RETURNING user_id`,
      )
      .all(member.user_id, member.digest_at);
    if (mine.length === 0) continue;

    const items = await db
      .prepare(
        `WITH claimed AS (
           INSERT INTO mailed_notifications (notification_id)
           SELECT n.id FROM notifications n
            WHERE n.user_id = ? AND n.read_at IS NULL
           ON CONFLICT DO NOTHING
           RETURNING notification_id
         )
         SELECT n.id, n.body, n.href FROM claimed c JOIN notifications n ON n.id = c.notification_id
          ORDER BY n.id`,
      )
      .all(member.user_id);

    const delivered =
      items.length > 0 &&
      (await send({
        to: member.email,
        ...digestEmail({
          items: items.map((item) => ({ body: item.body, url: `${baseUrl}${item.href ?? "/notifications"}` })),
          allUrl: `${baseUrl}/notifications`,
          unsubscribe: `${baseUrl}/unsubscribe/${member.token}`,
        }),
      }));
    if (delivered) {
      sent++;
      continue;
    }
    // Nothing went out, so the week is not spent and the notifications are still to mail.
    if (items.length > 0) await release(db, items.map((item) => item.id));
    await db
      .prepare("UPDATE mail_settings SET digest_at = ? WHERE user_id = ?")
      .run(member.digest_at, member.user_id);
  }
  return sent;
}

import test from "node:test";
import assert from "node:assert/strict";
import {
  confirmMail,
  mailPreferences,
  sendAlerts,
  sendDigests,
  setMailPreferences,
  unsubscribe,
} from "../src/lib/domain/mail-store.mjs";
import { createSighting } from "../src/lib/domain/sighting-store.mjs";
import { addUser, addVenue, addWork, testDb } from "./helpers.mjs";

const BASE = "https://verso.test";

/** A member with an address, what they asked to be mailed, and the address confirmed unless told otherwise. */
async function member(
  db,
  handle,
  { alerts = false, digest = false, email = `${handle}@example.test`, confirmed = true } = {},
) {
  const id = await addUser(db, handle);
  await db.prepare("UPDATE users SET email = ? WHERE id = ?").run(email, id);
  if (alerts || digest) {
    const token = await setMailPreferences(db, id, { alerts, digest });
    if (confirmed) assert.equal(await confirmMail(db, token), true);
  }
  return id;
}

const tokenOf = async (db, userId) =>
  (await db.prepare("SELECT token FROM mail_settings WHERE user_id = ?").get(userId)).token;

const tell = async (db, userId, body, kind = "like", href = "/work/x") =>
  (
    await db
      .prepare("INSERT INTO notifications (user_id, kind, body, href) VALUES (?,?,?,?) RETURNING id")
      .get(userId, kind, body, href)
  ).id;

/** A mail provider that keeps what it was handed. */
function outbox({ working = () => true } = {}) {
  const sent = [];
  const send = async (mail) => {
    if (!working(mail)) return false;
    sent.push(mail);
    return true;
  };
  return { sent, send };
}

const aWeekAgo = (db, userId) =>
  db
    .prepare(
      `UPDATE mail_settings
          SET digest_at = to_char((now() AT TIME ZONE 'utc') - interval '8 days', 'YYYY-MM-DD HH24:MI:SS')
        WHERE user_id = ?`,
    )
    .run(userId);

test("a watcher who asked for alerts is mailed once the sighting is stored, and once only", async () => {
  const db = await testDb();
  const ada = await member(db, "ada", { alerts: true });
  const bo = await member(db, "bo");
  const venueId = await addVenue(db, "the-gallery", { name: "The Gallery" });
  const workId = await addWork(db, "the-work", { title: "The Work" });
  await db.prepare("INSERT INTO watchlist (user_id, work_id) VALUES (?,?)").run(ada, workId);
  const { sent, send } = outbox();

  // Writing the sighting hands nothing to the mail provider: a slow one cannot delay it.
  const sighting = await createSighting(db, { userId: bo, workId, venueId, seenOn: "2026-07-29" });
  assert.ok(sighting.id);
  assert.equal(sent.length, 0);

  assert.equal(await sendAlerts(db, send, BASE), 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "ada@example.test");
  assert.match(sent[0].text, /The Work is on display at The Gallery\./);
  assert.match(sent[0].text, /https:\/\/verso\.test\/work\/the-work/);
  assert.match(sent[0].text, /https:\/\/verso\.test\/unsubscribe\/[\w-]{20,}/);
  assert.equal(sent[0].unsubscribe, sent[0].text.match(/https:\/\/verso\.test\/unsubscribe\/[\w-]+/)[0]);

  assert.equal(await sendAlerts(db, send, BASE), 0);
  assert.equal(sent.length, 1);
  await db.close();
});

test("nobody is mailed who did not ask, has no address, or has already read it", async () => {
  const db = await testDb();
  const silent = await member(db, "silent");
  const noAddress = await member(db, "noaddress", { alerts: true, digest: true, email: null });
  const reader = await member(db, "reader", { alerts: true, digest: true });
  await tell(db, silent, "one", "watchlist_on_display");
  await tell(db, noAddress, "two", "watchlist_on_display");
  const read = await tell(db, reader, "three", "watchlist_on_display");
  await db.prepare("UPDATE notifications SET read_at = created_at WHERE id = ?").run(read);
  const { sent, send } = outbox();

  assert.equal(await sendAlerts(db, send, BASE), 0);
  assert.equal(await sendDigests(db, send, BASE), 0);
  assert.deepEqual(sent, []);
  await db.close();
});

test("what was already in Alerts when mail was turned on is never mailed", async () => {
  const db = await testDb();
  const ada = await member(db, "ada", { alerts: true });
  await setMailPreferences(db, ada, { alerts: false, digest: false });
  await tell(db, ada, "old alert", "watchlist_on_display");
  await tell(db, ada, "old like");
  assert.equal(await setMailPreferences(db, ada, { alerts: true, digest: true }), null);
  const { sent, send } = outbox();

  await sendAlerts(db, send, BASE);
  await sendDigests(db, send, BASE);
  assert.deepEqual(sent, []);

  await tell(db, ada, "new alert", "watchlist_on_display");
  await sendAlerts(db, send, BASE);
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /new alert/);
  await db.close();
});

test("a send that fails is tried again, and two runs at once send one mail", async () => {
  const db = await testDb();
  const ada = await member(db, "ada", { alerts: true });
  await tell(db, ada, "the alert", "watchlist_on_display");
  let up = false;
  const { sent, send } = outbox({ working: () => up });

  assert.equal(await sendAlerts(db, send, BASE), 0);
  up = true;
  const [one, other] = await Promise.all([sendAlerts(db, send, BASE), sendAlerts(db, send, BASE)]);
  assert.equal(one + other, 1);
  assert.equal(sent.length, 1);
  await db.close();
});

test("a digest gathers what is new, at most once a week, and only when there is something", async () => {
  const db = await testDb();
  const ada = await member(db, "ada", { digest: true });
  const { sent, send } = outbox();

  assert.equal(await sendDigests(db, send, BASE), 0);
  await tell(db, ada, "@bo liked your review of The Work.", "like", "/work/the-work");
  await tell(db, ada, "@cy commented on your review.", "comment", "/work/other");
  assert.equal(await sendDigests(db, send, BASE), 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "ada@example.test");
  assert.match(sent[0].text, /@bo liked your review of The Work\.\n\s*https:\/\/verso\.test\/work\/the-work/);
  assert.match(sent[0].text, /@cy commented on your review\.\n\s*https:\/\/verso\.test\/work\/other/);
  assert.match(sent[0].text, /https:\/\/verso\.test\/unsubscribe\/[\w-]{20,}/);

  // Within the week nothing more is sent, whatever arrives.
  await tell(db, ada, "@dee followed you.", "follow", "/u/dee");
  assert.equal(await sendDigests(db, send, BASE), 0);

  await aWeekAgo(db, ada);
  assert.equal(await sendDigests(db, send, BASE), 1);
  assert.match(sent[1].text, /@dee followed you\./);
  assert.doesNotMatch(sent[1].text, /@bo liked/);

  // A quiet week sends nothing, and a failed send leaves the digest due.
  await aWeekAgo(db, ada);
  assert.equal(await sendDigests(db, send, BASE), 0);
  await tell(db, ada, "@eve liked your review of The Work.");
  assert.equal(await sendDigests(db, async () => false, BASE), 0);
  assert.equal(await sendDigests(db, send, BASE), 1);
  assert.match(sent[2].text, /@eve liked/);

  // Saving the same choice again does not start a new week; turning it off and on does.
  await setMailPreferences(db, ada, { alerts: false, digest: true });
  await tell(db, ada, "@fay liked your review of The Work.");
  assert.equal(await sendDigests(db, send, BASE), 0);
  await setMailPreferences(db, ada, { alerts: false, digest: false });
  await setMailPreferences(db, ada, { alerts: false, digest: true });
  await tell(db, ada, "@gus liked your review of The Work.");
  assert.equal(await sendDigests(db, send, BASE), 1);
  assert.match(sent[3].text, /@gus liked/);
  assert.doesNotMatch(sent[3].text, /@fay liked/);
  await db.close();
});

test("each kind of mail carries only what it was asked for", async () => {
  const db = await testDb();
  const alertsOnly = await member(db, "alertsonly", { alerts: true });
  const digestOnly = await member(db, "digestonly", { digest: true });
  await tell(db, alertsOnly, "a like for alertsonly.");
  await tell(db, digestOnly, "an alert for digestonly.", "watchlist_on_display");
  const { sent, send } = outbox();

  // A like is not an alert, and an alert is not sent at once to someone who asked for summaries.
  assert.equal(await sendAlerts(db, send, BASE), 0);
  assert.equal(await sendDigests(db, send, BASE), 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "digestonly@example.test");
  assert.match(sent[0].text, /an alert for digestonly\./);
  await db.close();
});

test("two summary runs at once send one summary and spend the week once", async () => {
  const db = await testDb();
  const ada = await member(db, "ada", { digest: true });
  await tell(db, ada, "first.");
  const { sent, send } = outbox();

  const [one, other] = await Promise.all([sendDigests(db, send, BASE), sendDigests(db, send, BASE)]);
  assert.equal(one + other, 1);
  await tell(db, ada, "second.");
  assert.equal(await sendDigests(db, send, BASE), 0);
  assert.equal(sent.length, 1);
  await db.close();
});

test("a long week is cut to twenty lines and a link to the rest", async () => {
  const db = await testDb();
  const ada = await member(db, "ada", { digest: true });
  for (let index = 1; index <= 23; index++) await tell(db, ada, `like number ${index}.`);
  const { sent, send } = outbox();

  await sendDigests(db, send, BASE);
  assert.equal((sent[0].text.match(/like number/g) ?? []).length, 20);
  assert.match(sent[0].text, /and 3 more: https:\/\/verso\.test\/notifications/);
  await db.close();
});

test("the link in a message turns all mail off without a session, and a guessed one does nothing", async () => {
  const db = await testDb();
  const ada = await member(db, "ada", { alerts: true, digest: true });
  const bo = await member(db, "bo", { alerts: true });
  await tell(db, ada, "first", "watchlist_on_display");
  const { sent, send } = outbox();
  await sendAlerts(db, send, BASE);
  const token = sent[0].text.match(/\/unsubscribe\/([\w-]+)/)[1];

  assert.equal(await unsubscribe(db, "not-a-token"), false);
  assert.deepEqual(await mailPreferences(db, ada), { alerts: true, digest: true, confirmed: true });

  assert.equal(await unsubscribe(db, token), true);
  assert.deepEqual(await mailPreferences(db, ada), { alerts: false, digest: false, confirmed: false });
  assert.deepEqual(await mailPreferences(db, bo), { alerts: true, digest: false, confirmed: true });

  await tell(db, ada, "second", "watchlist_on_display");
  await tell(db, ada, "a like");
  await sendAlerts(db, send, BASE);
  await sendDigests(db, send, BASE);
  assert.equal(sent.length, 1);

  // Whoever holds the account cannot undo that alone: the address has to confirm again.
  assert.equal(await setMailPreferences(db, ada, { alerts: true, digest: false }), token);
  await tell(db, ada, "third", "watchlist_on_display");
  await sendAlerts(db, send, BASE);
  assert.equal(sent.length, 1);

  // Confirmed, the same link keeps working, and nothing from the gap is sent.
  assert.equal(await confirmMail(db, token), true);
  await sendAlerts(db, send, BASE);
  assert.equal(sent.length, 1);
  await tell(db, ada, "fourth", "watchlist_on_display");
  await sendAlerts(db, send, BASE);
  assert.equal(sent.length, 2);
  assert.match(sent[1].text, /fourth/);
  assert.match(sent[1].text, new RegExp(`/unsubscribe/${token}`));
  await db.close();
});

test("nothing is mailed until the address has confirmed, and only what comes after", async () => {
  const db = await testDb();
  const ada = await member(db, "ada");
  const { sent, send } = outbox();

  const token = await setMailPreferences(db, ada, { alerts: true, digest: true });
  assert.match(token, /^[\w-]{20,}$/);
  assert.deepEqual(await mailPreferences(db, ada), { alerts: true, digest: true, confirmed: false });
  await tell(db, ada, "before confirming", "watchlist_on_display");
  await tell(db, ada, "a like before confirming");
  assert.equal(await sendAlerts(db, send, BASE), 0);
  assert.equal(await sendDigests(db, send, BASE), 0);

  // Saving again asks again, with the same link; a guessed link confirms nothing.
  assert.equal(await setMailPreferences(db, ada, { alerts: true, digest: true }), token);
  assert.equal(await confirmMail(db, "not-a-token"), false);
  assert.equal((await mailPreferences(db, ada)).confirmed, false);

  assert.equal(await confirmMail(db, token), true);
  assert.equal(await sendAlerts(db, send, BASE), 0);
  assert.equal(await sendDigests(db, send, BASE), 0);
  await tell(db, ada, "after confirming", "watchlist_on_display");
  assert.equal(await sendAlerts(db, send, BASE), 1);
  assert.match(sent[0].text, /after confirming/);

  // Once confirmed, changing the choices needs no second confirmation, even through "all off".
  assert.equal(await setMailPreferences(db, ada, { alerts: false, digest: false }), null);
  assert.equal(await setMailPreferences(db, ada, { alerts: true, digest: false }), null);
  assert.equal((await mailPreferences(db, ada)).confirmed, true);
  await db.close();
});

test("pressing the confirmation link again changes nothing", async () => {
  const db = await testDb();
  const ada = await member(db, "ada", { alerts: true, digest: true });
  const token = await tokenOf(db, ada);
  const { sent, send } = outbox();
  await tell(db, ada, "a like");
  assert.equal(await sendDigests(db, send, BASE), 1);
  await tell(db, ada, "waiting alert", "watchlist_on_display");
  await tell(db, ada, "another like");

  assert.equal(await confirmMail(db, token), true);

  // The alert is still to be mailed, and the week is still spent.
  assert.equal(await sendDigests(db, send, BASE), 0);
  assert.equal(await sendAlerts(db, send, BASE), 1);
  assert.match(sent[1].text, /waiting alert/);
  await db.close();
});

test("a link pressed after mail was turned off again confirms nothing", async () => {
  const db = await testDb();
  const ada = await member(db, "ada");
  const token = await setMailPreferences(db, ada, { alerts: true, digest: false });
  assert.equal(await setMailPreferences(db, ada, { alerts: false, digest: false }), null);

  assert.equal(await confirmMail(db, token), false);
  assert.equal(await setMailPreferences(db, ada, { alerts: true, digest: false }), token);
  await db.close();
});

function seeded(seed) {
  const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return { chance: (odds) => next() < odds, pick: (list) => list[Math.floor(next() * list.length)] };
}

test("whatever happens in whatever order, no alert is mailed twice or to someone who has mail off", async () => {
  const db = await testDb();
  const random = seeded(11);
  const members = [];
  for (const handle of ["ada", "bo", "cy"]) {
    members.push({ id: await member(db, handle), handle, alerts: false, digest: false, confirmed: false });
  }
  const delivered = new Map(); // notification body -> times mailed
  let serial = 0;
  let refusals = 0;
  let up = true;
  const send = async (mail) => {
    if (!up) return false;
    const owner = members.find((who) => mail.to === `${who.handle}@example.test`);
    assert.ok(owner.alerts || owner.digest, `${owner.handle} has mail off`);
    assert.ok(owner.confirmed, `${owner.handle} has not confirmed`);
    for (const body of mail.text.match(/n\d+\./g) ?? []) delivered.set(body, (delivered.get(body) ?? 0) + 1);
    return true;
  };

  for (let step = 0; step < 300; step++) {
    const who = random.pick(members);
    const act = random.pick([
      ...Array(8).fill("tell"),
      ...["set", "set", "set", "confirm", "confirm", "confirm", "unsubscribe", "read"],
      ...["alerts", "alerts", "alerts", "digests", "digests", "both", "both", "week", "week", "outage"],
    ]);
    if (act === "tell") await tell(db, who.id, `n${++serial}.`, random.chance(0.5) ? "watchlist_on_display" : "like");
    if (act === "set") {
      who.alerts = random.chance(0.8);
      who.digest = random.chance(0.8);
      await setMailPreferences(db, who.id, who);
    }
    if (act === "confirm" && (who.alerts || who.digest)) {
      who.confirmed = await confirmMail(db, await tokenOf(db, who.id));
      assert.equal(who.confirmed, true);
    }
    if (act === "unsubscribe" && (who.alerts || who.digest)) {
      await unsubscribe(db, await tokenOf(db, who.id));
      Object.assign(who, { alerts: false, digest: false, confirmed: false });
    }
    if (act === "read") await db.prepare("UPDATE notifications SET read_at = created_at WHERE user_id = ?").run(who.id);
    if (["alerts", "digests", "both"].includes(act) && members.some((m) => (m.alerts || m.digest) && !m.confirmed)) {
      refusals++;
    }
    if (act === "alerts") await sendAlerts(db, send, BASE);
    if (act === "digests") await sendDigests(db, send, BASE);
    if (act === "both") await Promise.all([sendAlerts(db, send, BASE), sendDigests(db, send, BASE), sendAlerts(db, send, BASE)]);
    if (act === "week") await aWeekAgo(db, who.id);
    if (act === "outage") up = !up;
  }
  up = true;
  await sendAlerts(db, send, BASE);

  assert.ok(delivered.size > 10, `only ${delivered.size} delivered: the run proves little`);
  assert.ok(refusals > 3, `only ${refusals} runs with someone unconfirmed: the run proves little`);
  for (const [body, times] of delivered) assert.equal(times, 1, `${body} mailed ${times} times`);
  await db.close();
});

test("one run mails a bounded number of alerts, oldest first, and the next takes the rest", async () => {
  const db = await testDb();
  const ada = await member(db, "ada", { alerts: true });
  await db
    .prepare(
      `INSERT INTO notifications (user_id, kind, body)
       SELECT ?, 'watchlist_on_display', 'alert ' || n FROM generate_series(1, 310) n`,
    )
    .run(ada);
  const { sent, send } = outbox();
  assert.equal(await sendAlerts(db, send, BASE), 300);
  assert.equal(sent[0].subject, "alert 1");
  assert.equal(await sendAlerts(db, send, BASE), 10);
  assert.equal(await sendAlerts(db, send, BASE), 0);
});

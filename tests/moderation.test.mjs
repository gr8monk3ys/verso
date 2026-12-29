import test from "node:test";
import assert from "node:assert/strict";
import {
  VISIBLE_COMMENTS,
  appeal,
  appealFor,
  openAppeals,
  openReports,
  report,
  resolveAppeal,
  resolveReport,
} from "../src/lib/domain/moderation.mjs";
import { EXPORT_FORMAT, exportRows, importSightings } from "../src/lib/domain/export-store.mjs";
import { AUTOMATED_NOTE_PREFIX } from "../src/lib/domain/screening.mjs";
import { PUBLIC_SIGHTINGS, createSighting } from "../src/lib/domain/sighting-store.mjs";
import { addComment } from "../src/lib/domain/social-store.mjs";
import { addUser, addVenue, addWork, testDb } from "./helpers.mjs";

const REVIEW = "A review its owner stands by.";
const REPLY = "A reply its author stands by.";

/** A reviewed work with one reply under it, a stranger, and a member of staff. */
async function world() {
  const db = await testDb();
  const venue = await addVenue(db, "met");
  const work = await addWork(db, "harvesters");
  const owner = await addUser(db, "owner");
  const replier = await addUser(db, "replier");
  const stranger = await addUser(db, "stranger");
  const staff = await addUser(db, "staff");
  const sighting = (
    await createSighting(db, { userId: owner, workId: work, venueId: venue, seenOn: "2026-07-01", rating: 8, review: REVIEW })
  ).id;
  await addComment(db, replier, sighting, REPLY);
  const comment = (await db.prepare("SELECT id FROM comments WHERE sighting_id = ?").get(sighting)).id;

  const reviewSeen = async () =>
    (await db.prepare(`SELECT review FROM ${PUBLIC_SIGHTINGS} s WHERE id = ?`).get(sighting)).review;
  const replySeen = async () =>
    Boolean(await db.prepare(`SELECT 1 FROM ${VISIBLE_COMMENTS} c WHERE c.id = ?`).get(comment));
  /** Files a report and returns its id; with no reporter it is an automated one. */
  const file = async (subjectType, reporterId = stranger) => {
    const subjectId = subjectType === "sighting" ? sighting : comment;
    await report(db, { reporterId, subjectType, subjectId, reason: "spam" });
    return (
      await db
        .prepare("SELECT MAX(id) AS id FROM reports WHERE subject_type = ? AND subject_id = ?")
        .get(subjectType, subjectId)
    ).id;
  };
  const hide = async (subjectType) => resolveReport(db, await file(subjectType, null), staff, "actioned");
  const told = async (userId) =>
    (await db.prepare("SELECT body FROM notifications WHERE user_id = ? AND kind = 'moderation' ORDER BY id").all(userId)).map(
      (row) => row.body,
    );
  return { db, owner, replier, stranger, staff, sighting, comment, reviewSeen, replySeen, file, hide, told };
}

test("a report leaves the queue when what it was about is deleted", async () => {
  const w = await world();
  await w.file("sighting");
  await w.file("comment");
  await report(w.db, { reporterId: w.stranger, subjectType: "user", subjectId: w.replier, reason: "spam" });
  assert.deepEqual(
    (await openReports(w.db)).map((row) => [row.subject_type, row.subject_summary, row.subject_owner]),
    [["sighting", "harvesters", "owner"], ["comment", REPLY, "replier"], ["user", "replier", null]],
  );

  await w.db.prepare("DELETE FROM users WHERE id = ?").run(w.replier);
  assert.deepEqual((await openReports(w.db)).map((row) => row.subject_type), ["sighting"]);
  await w.db.prepare("DELETE FROM sightings WHERE id = ?").run(w.sighting);
  assert.deepEqual(await openReports(w.db), []);
});

test("a reply staff removed is kept, gone for everyone else, and its author is told", async () => {
  const w = await world();
  await w.hide("comment");
  assert.equal(await w.replySeen(), false);
  assert.equal((await w.db.prepare("SELECT body FROM comments WHERE id = ?").get(w.comment)).body, REPLY);
  assert.deepEqual(await w.told(w.replier), ["Staff removed a reply of yours. You can ask them to look again, once."]);
  assert.deepEqual(await w.told(w.owner), []);
});

test("a removed reply comes back when staff restore it on appeal", async () => {
  const w = await world();
  await w.hide("comment");
  assert.equal(await appeal(w.db, w.replier, { subjectType: "comment", subjectId: w.comment, note: "It was a joke." }), true);
  const [open] = await openAppeals(w.db);
  assert.equal(open.note, "It was a joke.");
  assert.equal(open.subject_summary, REPLY);
  assert.equal(open.owner_handle, "replier");
  await resolveAppeal(w.db, open.id, w.staff, true);
  assert.equal(await w.replySeen(), true);
  assert.deepEqual(await openAppeals(w.db), []);
  assert.equal((await w.told(w.replier)).at(-1), "Staff looked again and put your reply back.");
});

test("a hidden review comes back on appeal as its owner left it", async () => {
  const w = await world();
  await w.hide("sighting");
  assert.equal(await w.reviewSeen(), null);
  assert.deepEqual(await w.told(w.owner), [
    "Staff hid your review of harvesters from other people. You can ask them to look again, once.",
  ]);
  assert.equal(await appeal(w.db, w.owner, { subjectType: "sighting", subjectId: w.sighting }), true);
  const [open] = await openAppeals(w.db);
  assert.equal(open.subject_summary, REVIEW);
  await resolveAppeal(w.db, open.id, w.staff, true);
  assert.equal(await w.reviewSeen(), REVIEW);
  assert.equal((await w.told(w.owner)).at(-1), "Staff looked again and put your review of harvesters back.");
});

test("restoring a review does not publish one its owner has since made private", async () => {
  const w = await world();
  await w.hide("sighting");
  await appeal(w.db, w.owner, { subjectType: "sighting", subjectId: w.sighting });
  await w.db.prepare("UPDATE sightings SET review_public = 0 WHERE id = ?").run(w.sighting);
  await resolveAppeal(w.db, (await openAppeals(w.db))[0].id, w.staff, true);
  assert.equal(await w.reviewSeen(), null);
});

test("an appeal staff turn down leaves it hidden and says so", async () => {
  const w = await world();
  await w.hide("sighting");
  await appeal(w.db, w.owner, { subjectType: "sighting", subjectId: w.sighting });
  await resolveAppeal(w.db, (await openAppeals(w.db))[0].id, w.staff, false);
  assert.equal(await w.reviewSeen(), null);
  assert.equal((await appealFor(w.db, "sighting", w.sighting)).status, "refused");
  assert.equal((await w.told(w.owner)).at(-1), "Staff looked again and kept your review of harvesters hidden.");
});

test("only the owner can appeal, only what staff hid, and only once", async () => {
  const w = await world();
  const ask = (userId) => appeal(w.db, userId, { subjectType: "sighting", subjectId: w.sighting });
  assert.equal(await ask(w.owner), false, "nothing is hidden yet");
  await w.hide("sighting");
  assert.equal(await ask(w.stranger), false, "not theirs");
  assert.equal(await appeal(w.db, w.owner, { subjectType: "comment", subjectId: w.comment }), false, "not theirs, not hidden");
  assert.equal(await appeal(w.db, w.owner, { subjectType: "user", subjectId: w.owner }), false, "not something to appeal");
  assert.equal(await ask(w.owner), true);
  assert.equal(await ask(w.owner), false, "already asked");
  await resolveAppeal(w.db, (await openAppeals(w.db))[0].id, w.staff, true);
  await w.hide("sighting");
  assert.equal(await w.reviewSeen(), null);
  assert.equal(await ask(w.owner), false, "hidden a second time: the one appeal is spent");
});

test("a report staff dismissed, or decided twice, changes nothing more", async () => {
  const w = await world();
  const dismissed = await w.file("comment");
  await resolveReport(w.db, dismissed, w.staff, "dismissed");
  assert.equal(await w.replySeen(), true);
  await resolveReport(w.db, dismissed, w.staff, "actioned");
  assert.equal(await w.replySeen(), true, "a decided report stays decided");
  assert.deepEqual(await w.told(w.replier), []);
});

/** A member who signed up `daysAgo` days back. */
async function memberSince(db, handle, daysAgo) {
  const createdAt = new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 19).replace("T", " ");
  return addUser(db, handle, { createdAt });
}

const automated = async (db) =>
  db.prepare("SELECT subject_type, subject_id, reason, note FROM reports WHERE reporter_id IS NULL ORDER BY id").all();

test("a new account posting links at volume is reported automatically", async () => {
  const w = await world();
  const fresh = await memberSince(w.db, "fresh", 1);
  await addComment(w.db, fresh, w.sighting, "Great deals at https://example.test/a");
  await addComment(w.db, fresh, w.sighting, "More at www.example.test");
  assert.deepEqual(await automated(w.db), [], "two posts with links are not volume");

  await addComment(w.db, fresh, w.sighting, "And HTTP://EXAMPLE.TEST/c too");
  const third = (await w.db.prepare("SELECT MAX(id) AS id FROM comments").get()).id;
  const reports = await automated(w.db);
  assert.equal(reports.length, 1);
  assert.deepEqual(
    { ...reports[0] },
    {
      subject_type: "comment",
      subject_id: third,
      reason: "spam",
      note: `${AUTOMATED_NOTE_PREFIX} (new account, 3 posts with links in a day)`,
    },
  );
  assert.equal(await w.db.prepare(`SELECT 1 FROM ${VISIBLE_COMMENTS} c WHERE c.id = ?`).get(third) !== undefined, true, "reported, not hidden");
});

test("reviews with links count towards the volume, and the review that crosses it is the one reported", async () => {
  const w = await world();
  const fresh = await memberSince(w.db, "fresh", 2);
  const venue = (await w.db.prepare("SELECT id FROM venues").get()).id;
  const work = (await w.db.prepare("SELECT id FROM works").get()).id;
  await addComment(w.db, fresh, w.sighting, "see https://example.test/1");
  await addComment(w.db, fresh, w.sighting, "see https://example.test/2");
  const { id } = await createSighting(w.db, { userId: fresh, workId: work, venueId: venue, rating: 6, review: "Buy at https://example.test/3" });
  const reports = await automated(w.db);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].subject_type, "sighting");
  assert.equal(reports[0].subject_id, id);
});

test("an account past its first week, and posts without links, are left alone", async () => {
  const w = await world();
  const settled = await memberSince(w.db, "settled", 8);
  const fresh = await memberSince(w.db, "fresh", 0);
  for (let n = 0; n < 5; n++) {
    await addComment(w.db, settled, w.sighting, `link ${n}: https://example.test/${n}`);
    await addComment(w.db, fresh, w.sighting, `no link here, number ${n}`);
  }
  assert.deepEqual(await automated(w.db), []);
});

test("a review on a private account is never reported, however many links its owner posts", async () => {
  const w = await world();
  const venue = (await w.db.prepare("SELECT id FROM venues").get()).id;
  const work = (await w.db.prepare("SELECT id FROM works").get()).id;
  const fresh = await memberSince(w.db, "fresh", 1);
  await w.db.prepare("UPDATE users SET is_private = 1 WHERE id = ?").run(fresh);
  for (let n = 0; n < 3; n++) await addComment(w.db, fresh, w.sighting, `reply ${n} https://example.test/${n}`);
  assert.equal((await automated(w.db)).length, 1, "the replies are public, so the third is reported");
  await createSighting(w.db, { userId: fresh, workId: work, venueId: venue, rating: 6, review: "Diary: https://example.test/x" });
  assert.deepEqual((await automated(w.db)).map((row) => row.subject_type), ["comment"]);
});

test("a private sighting is never reported, whatever its owner has posted in public", async () => {
  const w = await world();
  const venue = (await w.db.prepare("SELECT id FROM venues").get()).id;
  const work = (await w.db.prepare("SELECT id FROM works").get()).id;
  const fresh = await memberSince(w.db, "fresh", 1);
  for (let n = 0; n < 3; n++) await addComment(w.db, fresh, w.sighting, `reply ${n} https://example.test/${n}`);
  await createSighting(w.db, { userId: fresh, workId: work, venueId: venue, rating: 6, review: "Mine alone: https://example.test/x", isPrivate: true });
  assert.deepEqual((await automated(w.db)).map((row) => row.subject_type), ["comment"]);
});

test("a new account importing reviews full of links gets one report, and a private import gets none", async () => {
  const w = await world();
  const venue = (await w.db.prepare("SELECT id FROM venues").get()).id;
  const work = (await w.db.prepare("SELECT id FROM works").get()).id;
  const source = await memberSince(w.db, "source", 400);
  for (let n = 0; n < 4; n++) {
    const { id } = await createSighting(w.db, { userId: source, workId: work, venueId: venue, rating: 6, review: `Shop ${n}: https://example.test/${n}` });
    await w.db.prepare("UPDATE sightings SET created_at = ?, updated_at = ? WHERE id = ?").run(`2021-03-0${n + 1} 05:06:07`, `2021-03-0${n + 1} 05:06:07`, id);
  }
  const rows = JSON.parse(JSON.stringify(await exportRows(w.db, source)));
  /** The four reviews, each private or not as `isPrivate` says for its place in the file. */
  const file = (isPrivate) => ({
    format: EXPORT_FORMAT,
    exported_at: "2026-12-14T00:00:00.000Z",
    user: { handle: "source" },
    sightings: rows.map((row, index) => ({ ...row, is_private: isPrivate(index) })),
  });

  const quiet = await memberSince(w.db, "quiet", 1);
  assert.equal((await importSightings(w.db, quiet, file(() => true))).added, 4);
  assert.deepEqual(await automated(w.db), []);

  const mixed = await memberSince(w.db, "mixed", 1);
  assert.equal((await importSightings(w.db, mixed, file((index) => index < 2))).added, 4);
  assert.deepEqual(await automated(w.db), [], "two public reviews with links are not volume");

  const loud = await memberSince(w.db, "loud", 1);
  assert.equal((await importSightings(w.db, loud, file(() => false))).added, 4);
  const reports = await automated(w.db);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].note, `${AUTOMATED_NOTE_PREFIX} (new account, 4 posts with links in one import)`);
  assert.equal((await w.db.prepare("SELECT user_id FROM sightings WHERE id = ?").get(reports[0].subject_id)).user_id, loud);
});

test("whatever staff and members do, in any order, what others see follows the last staff decision", async () => {
  let state = 20261214;
  const next = (n) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % n;
  };
  const seen = { hides: 0, hiddenAgain: 0, restores: 0, keptHidden: 0, refusedAppeals: 0 };
  // One appeal per review or reply is all a world can hold, so several worlds are walked.
  for (let run = 0; run < 6; run++) {
  const w = await world();
  const reporters = [w.stranger, await addUser(w.db, "r2"), await addUser(w.db, "r3")];
  const subjects = {
    sighting: { id: w.sighting, owner: w.owner, hidden: false, appeal: "none" },
    comment: { id: w.comment, owner: w.replier, hidden: false, appeal: "none" },
  };
  let ownerPublic = true;
  const expectedNotes = { [w.owner]: 0, [w.replier]: 0 };
  const openReports = () => w.db.prepare("SELECT id, subject_type FROM reports WHERE status = 'open' ORDER BY id").all();
  const ACTIONS = [
    "report", "report", "auto", "auto", "uphold", "uphold", "uphold", "dismiss", "toggle",
    "appeal", "appeal", "appeal", "stranger", "restore", "restore", "keep", "keep", "again",
  ];

  for (let step = 0; step < 150; step++) {
    const type = next(2) ? "sighting" : "comment";
    const subject = subjects[type];
    const action = ACTIONS[next(ACTIONS.length)];
    if (action === "report") await w.file(type, reporters[next(reporters.length)]);
    if (action === "auto") await w.file(type, null);
    if (action === "uphold" || action === "dismiss") {
      const open = await openReports();
      if (open.length) {
        const picked = open[next(open.length)];
        await resolveReport(w.db, picked.id, w.staff, action === "uphold" ? "actioned" : "dismissed");
        const hit = subjects[picked.subject_type];
        if (action === "uphold" && !hit.hidden) {
          hit.hidden = true;
          expectedNotes[hit.owner]++;
          seen.hides++;
          if (hit.appeal === "restored") seen.hiddenAgain++;
        }
      }
    }
    if (action === "toggle") {
      ownerPublic = !ownerPublic;
      await w.db.prepare("UPDATE sightings SET review_public = ? WHERE id = ? AND user_id = ?").run(ownerPublic ? 1 : 0, w.sighting, w.owner);
    }
    if (action === "appeal" || action === "stranger") {
      const asker = action === "appeal" ? subject.owner : w.stranger;
      const allowed = action === "appeal" && subject.hidden && subject.appeal === "none";
      assert.equal(await appeal(w.db, asker, { subjectType: type, subjectId: subject.id }), allowed, `run ${run} step ${step}: ${action} on ${type}`);
      if (allowed) subject.appeal = "open";
      else seen.refusedAppeals++;
    }
    if (action === "restore" || action === "keep") {
      const open = await openAppeals(w.db);
      if (open.length) {
        const picked = open[next(open.length)];
        await resolveAppeal(w.db, picked.id, w.staff, action === "restore");
        const hit = subjects[picked.subject_type];
        hit.appeal = action === "restore" ? "restored" : "refused";
        if (action === "restore") hit.hidden = false;
        expectedNotes[hit.owner]++;
        seen[action === "restore" ? "restores" : "keptHidden"]++;
      }
    }
    if (action === "again") {
      const decided = await w.db.prepare("SELECT id FROM reports WHERE status <> 'open' ORDER BY id").all();
      if (decided.length) await resolveReport(w.db, decided[next(decided.length)].id, w.staff, next(2) ? "actioned" : "dismissed");
      const closed = await w.db.prepare("SELECT id FROM appeals WHERE status <> 'open' ORDER BY id").all();
      if (closed.length) await resolveAppeal(w.db, closed[next(closed.length)].id, w.staff, Boolean(next(2)));
    }

    assert.equal(await w.reviewSeen(), ownerPublic && !subjects.sighting.hidden ? REVIEW : null, `run ${run} step ${step} after ${action}`);
    assert.equal(await w.replySeen(), !subjects.comment.hidden, `run ${run} step ${step} after ${action}`);
    for (const [name, subject_] of Object.entries(subjects)) {
      const row = await appealFor(w.db, name, subject_.id);
      assert.equal(row?.status ?? "none", subject_.appeal, `run ${run} step ${step}: ${name} appeal`);
    }
    assert.equal((await w.told(w.owner)).length, expectedNotes[w.owner], `run ${run} step ${step} after ${action}: owner told`);
    assert.equal((await w.told(w.replier)).length, expectedNotes[w.replier], `run ${run} step ${step} after ${action}: replier told`);
  }
  }
  assert.ok(
    seen.hides >= 10 && seen.hiddenAgain >= 3 && seen.restores >= 3 && seen.keptHidden >= 2 && seen.refusedAppeals > 50,
    `the walks proved little: ${JSON.stringify(seen)}`,
  );
});

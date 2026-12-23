import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { checkoutUrl, endPatronage, isPatron, manageUrl, patronRecord, syncPatron } from "../src/lib/domain/patrons.mjs";
import { backdropChoices, backdropOf, centuryName, copyList, patronStats, setBackdrop } from "../src/lib/domain/patron-extras.mjs";
import { startStripe } from "../e2e/stripe-stand-in.mjs";
import { addUser, addWork, testDb } from "./helpers.mjs";

const site = { priceId: "price_test", baseUrl: "https://verso.example" };
let stand, stripe;
before(async () => {
  stand = await startStripe();
  const { hostname, port } = new URL(stand.url);
  stripe = new Stripe("sk_test_x", { host: hostname, port: Number(port), protocol: "http", maxNetworkRetries: 0 });
});
after(() => stand.close());

const pay = async (url) => assert.equal((await fetch(url, { method: "POST", redirect: "manual" })).status, 303);

async function adaPays() {
  const db = await testDb();
  // A stand-in that lives through the whole file must not take one test's Ada for another's.
  const ada = await addUser(db, "ada", { createdAt: `2026-01-01 00:00:${String(Math.random()).slice(2, 8)}` });
  await pay(await checkoutUrl(db, stripe, { id: ada, email: "ada@example.com" }, site));
  const { customer_id } = await patronRecord(db, ada);
  await syncPatron(db, stripe, customer_id);
  return { db, ada, customer: customer_id };
}

test("paying makes a member a patron, and nothing before it does", async () => {
  const db = await testDb();
  const ada = await addUser(db, "ada");
  const url = await checkoutUrl(db, stripe, { id: ada, email: "not an address" }, site);
  assert.equal(await isPatron(db, ada), false);
  const asked = stand.calls.filter((call) => call.path === "/v1/checkout/sessions").at(-1).form;
  assert.equal(asked.mode, "subscription");
  assert.equal(asked["line_items[0][price]"], "price_test");
  assert.ok(!Object.keys(asked).some((name) => name.startsWith("payment_method_types")));

  await pay(url);
  const { customer_id } = await patronRecord(db, ada);
  assert.equal(await syncPatron(db, stripe, customer_id), true);
  assert.equal(await isPatron(db, ada), true);
  assert.match((await patronRecord(db, ada)).period_end, /^\d{4}-\d{2}-\d{2}$/);
});

test("pressing twice makes one customer, and a patron is never sold a second subscription", async () => {
  const { db, ada, customer } = await adaPays();
  assert.equal(stand.customers.get(customer).subscriptions.length, 1);
  assert.match(await checkoutUrl(db, stripe, { id: ada, email: "ada@example.com" }, site), /\/portal\//);

  const ben = await addUser(db, "ben");
  const before = stand.customers.size;
  await Promise.all([1, 2].map(() => checkoutUrl(db, stripe, { id: ben, email: "ben@example.com" }, site)));
  assert.equal(stand.customers.size, before + 1);
});

test("cancelling keeps the year that was paid for, and the end of it ends the perks", async () => {
  const { db, ada, customer } = await adaPays();
  await pay(await manageUrl(db, stripe, ada, site.baseUrl));
  await syncPatron(db, stripe, customer);
  assert.equal(await isPatron(db, ada), true);
  assert.equal((await patronRecord(db, ada)).cancelling, 1);

  stand.customers.get(customer).subscriptions[0].status = "canceled";
  await syncPatron(db, stripe, customer);
  assert.equal(await isPatron(db, ada), false);
  assert.match(await checkoutUrl(db, stripe, { id: ada, email: "ada@example.com" }, site), /\/pay\//);
});

test("a failed renewal keeps the perks while Stripe retries, and an unpaid start gives none", async () => {
  const { db, ada, customer } = await adaPays();
  const [subscription] = stand.customers.get(customer).subscriptions;
  for (const [status, entitled] of [["past_due", true], ["unpaid", false], ["incomplete", false], ["paused", false]]) {
    subscription.status = status;
    await syncPatron(db, stripe, customer);
    assert.equal(await isPatron(db, ada), entitled, status);
  }
  // An old ended subscription never hides a running one.
  stand.subscribe(customer, "active");
  stand.subscribe(customer, "incomplete_expired");
  await syncPatron(db, stripe, customer);
  assert.equal(await isPatron(db, ada), true);
});

test("an event about a customer who is not a member here changes nothing", async () => {
  const db = await testDb();
  assert.equal(await syncPatron(db, stripe, "cus_stranger"), false);
});

test("deleting an account ends the subscription first, and is refused when that cannot be done", async () => {
  const { db, ada, customer } = await adaPays();
  await assert.rejects(endPatronage(db, null, ada), /cannot be ended/);
  const unreachable = new Stripe("sk_test_x", { host: "localhost", port: 1, protocol: "http", maxNetworkRetries: 0 });
  await assert.rejects(endPatronage(db, unreachable, ada));
  assert.ok(stand.customers.has(customer));

  await endPatronage(db, stripe, ada);
  assert.ok(!stand.customers.has(customer));
  await endPatronage(db, stripe, ada); // already gone from Stripe: nothing left to end
  await endPatronage(db, null, await addUser(db, "ben")); // never paid
});

const picture = (db, id) => db.prepare("UPDATE works SET image_url = 'https://www.artic.edu/x.jpg' WHERE id = ?").run(id);

test("a backdrop is a pictured work the patron has logged, and goes when the patronage does", async () => {
  const { db, ada, customer } = await adaPays();
  const [seen, unseen, plain] = [await addWork(db, "seen"), await addWork(db, "unseen"), await addWork(db, "plain")];
  await picture(db, seen);
  await picture(db, unseen);
  await db.prepare("INSERT INTO sightings (user_id, work_id) VALUES (?,?), (?,?)").run(ada, seen, ada, plain);
  assert.deepEqual((await backdropChoices(db, ada)).map((work) => work.id), [seen]);

  for (const wrong of [unseen, plain, 999]) {
    await setBackdrop(db, ada, wrong);
    assert.equal(await backdropOf(db, ada), undefined);
  }
  await setBackdrop(db, ada, seen);
  assert.equal((await backdropOf(db, ada)).slug, "seen");

  stand.customers.get(customer).subscriptions[0].status = "canceled";
  await syncPatron(db, stripe, customer);
  assert.equal(await backdropOf(db, ada), undefined);
});

test("a patron can copy a public list: its works in order, private, without the notes", async () => {
  const { db, ada } = await adaPays();
  const ben = await addUser(db, "ben");
  const [one, two] = [await addWork(db, "one"), await addWork(db, "two")];
  const list = async (slug, isPublic) =>
    (await db.prepare("INSERT INTO lists (user_id, slug, title, is_public, is_ranked) VALUES (?,?,?,?,1) RETURNING id").get(ben, slug, slug, isPublic)).id;
  const shared = await list("best-hands", 1);
  await db.prepare("INSERT INTO list_items (list_id, work_id, position, note) VALUES (?,?,1,'mine'), (?,?,0,'')").run(shared, one, shared, two);

  assert.equal(await copyList(db, ada, shared), "best-hands");
  assert.equal(await copyList(db, ada, shared), "best-hands-2");
  const copy = await db.prepare("SELECT * FROM lists WHERE user_id = ? AND slug = 'best-hands'").get(ada);
  assert.deepEqual([copy.is_public, copy.is_ranked, copy.description], [0, 1, "Copied from a list by @ben."]);
  assert.deepEqual(
    await db.prepare("SELECT work_id, note FROM list_items WHERE list_id = ? ORDER BY position").all(copy.id),
    [{ work_id: two, note: "" }, { work_id: one, note: "" }],
  );

  assert.equal(await copyList(db, ada, await list("secret", 0)), undefined);
  assert.equal(await copyList(db, ben, shared), undefined, "not a patron");
  await db.prepare("INSERT INTO blocks (blocker_id, blocked_id) VALUES (?,?)").run(ben, ada);
  assert.equal(await copyList(db, ada, shared), undefined, "blocked");
});

test("the longer stats count works once and keep private sightings from visitors", async () => {
  const db = await testDb();
  const [ada, ben, cy] = [await addUser(db, "ada"), await addUser(db, "ben"), await addUser(db, "cy")];
  const urn = await addWork(db, "urn", { year: -450 });
  const portrait = await addWork(db, "portrait", { year: 1900 });
  await db.prepare("UPDATE works SET classification = 'Paintings', culture = 'French' WHERE id = ?").run(portrait);
  await db
    .prepare(
      `INSERT INTO sightings (user_id, work_id, rating, is_private)
       VALUES (?,?,10,0), (?,?,NULL,0), (?,?,NULL,1), (?,?,4,0), (?,?,2,0)`,
    )
    .run(ada, portrait, ada, portrait, ada, urn, ben, portrait, cy, portrait);

  const own = await patronStats(db, ada, ada);
  assert.deepEqual(own.centuries, [{ century: -5, n: 1 }, { century: 19, n: 1 }]);
  assert.deepEqual(own.kinds, [{ name: "Paintings", n: 1 }]);
  assert.deepEqual(own.cultures, [{ name: "French", n: 1 }]);
  assert.deepEqual(own.apart.map((work) => [work.slug, work.mine, work.others]), [["portrait", 10, 3]]);
  assert.deepEqual((await patronStats(db, ada, null)).centuries, [{ century: 19, n: 1 }]);
});

test("centuries are named the way people say them", () => {
  assert.deepEqual([19, 21, 2, 3, 11, 13, -5, -1].map(centuryName), [
    "19th century", "21st century", "2nd century", "3rd century", "11th century", "13th century", "5th century BC", "1st century BC",
  ]);
});

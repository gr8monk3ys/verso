/**
 * Patrons: members who pay for Verso once a year.
 *
 * Stripe holds the truth about who has paid, and this table is a copy of the
 * part the pages need. The copy is only ever made by asking Stripe how things
 * stand now (syncPatron), never from what an event says: events arrive late,
 * twice and out of order, and a copy that was asked for cannot be stale.
 *
 * Every function takes the database and, where it needs one, a Stripe client.
 */
import { plainAddress } from "../address.mjs";

/** A failed renewal keeps its perks while Stripe retries the card. */
const ENTITLED = ["active", "trialing", "past_due"];

/** Whether somebody is a patron, in SQL, given the column that holds their id. */
export const PATRON = (userId) =>
  `EXISTS (SELECT 1 FROM patrons pt WHERE pt.user_id = ${userId} AND pt.status IN (${ENTITLED.map((status) => `'${status}'`).join(", ")}))`;

/** @param {any} db @param {number} userId @returns {Promise<boolean>} */
export async function isPatron(db, userId) {
  return Boolean((await db.prepare(`SELECT ${PATRON("?::integer")} AS yes`).get(userId)).yes);
}

/**
 * @param {any} db @param {number} userId
 * @returns {Promise<{customer_id: string, status: string, period_end: string | null, cancelling: number} | undefined>}
 */
export async function patronRecord(db, userId) {
  return db.prepare("SELECT customer_id, status, period_end, cancelling FROM patrons WHERE user_id = ?").get(userId);
}

/**
 * Copy how a customer's subscription stands now.
 *
 * @param {any} db @param {any} stripe @param {string} customerId
 * @returns {Promise<boolean>} whether the customer is a member here
 */
export async function syncPatron(db, stripe, customerId) {
  const known = await db.prepare("SELECT user_id FROM patrons WHERE customer_id = ?").get(customerId);
  if (!known) return false;
  const { data } = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 });
  const newest = [...data].sort((a, b) => b.created - a.created);
  const current = newest.find((subscription) => ENTITLED.includes(subscription.status)) ?? newest[0];
  // Stripe marks a coming cancellation in one of two ways, depending on where it was made.
  const ends = current?.cancel_at ?? current?.items.data[0]?.current_period_end;
  await db
    .prepare("UPDATE patrons SET status = ?, period_end = ?, cancelling = ? WHERE customer_id = ?")
    .run(
      current?.status ?? "none",
      ends ? new Date(ends * 1000).toISOString().slice(0, 10) : null,
      current?.cancel_at || current?.cancel_at_period_end ? 1 : 0,
      customerId,
    );
  return true;
}

/**
 * Where to send a member to pay. Somebody who already pays goes to the page
 * that manages it, so two open tabs cannot buy two subscriptions.
 *
 * @param {any} db @param {any} stripe
 * @param {{id: number, email?: string | null}} user
 * @param {{priceId: string, baseUrl: string}} site
 * @returns {Promise<string>}
 */
export async function checkoutUrl(db, stripe, user, { priceId, baseUrl }) {
  let record = await patronRecord(db, user.id);
  if (!record) {
    const { created_at } = await db.prepare("SELECT created_at FROM users WHERE id = ?").get(user.id);
    const customer = await stripe.customers.create(
      { email: plainAddress(user.email) ?? undefined },
      // Pressed twice, it is one customer.
      { idempotencyKey: `verso-customer-${user.id}-${created_at}` },
    );
    await db
      .prepare("INSERT INTO patrons (user_id, customer_id) VALUES (?, ?) ON CONFLICT (user_id) DO NOTHING")
      .run(user.id, customer.id);
    record = await patronRecord(db, user.id);
  }
  await syncPatron(db, stripe, record.customer_id);
  if (await isPatron(db, user.id)) return manageUrl(db, stripe, user.id, baseUrl);

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: record.customer_id,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${baseUrl}/patron?paid=1`,
    cancel_url: `${baseUrl}/patron`,
    integration_identifier: "verso-patron-qmxtbwzk",
  });
  return session.url;
}

/** Stripe's page for the card, the receipts and cancelling. */
export async function manageUrl(db, stripe, userId, baseUrl) {
  const { customer_id } = await patronRecord(db, userId);
  const session = await stripe.billingPortal.sessions.create({
    customer: customer_id,
    return_url: `${baseUrl}/patron?paid=1`,
  });
  return session.url;
}

/**
 * Before an account is deleted: end the subscription now and take their
 * details out of Stripe. Throws when Stripe cannot be reached, and then the
 * account must stay, because an account that is gone cannot stop a payment.
 *
 * @param {any} db @param {any} stripe null when payments are not set up
 * @param {number} userId
 */
export async function endPatronage(db, stripe, userId) {
  const record = await patronRecord(db, userId);
  if (!record) return;
  if (!stripe) {
    if (await isPatron(db, userId)) throw new Error("payments are not set up, so a subscription cannot be ended");
    return;
  }
  try {
    await stripe.customers.del(record.customer_id);
  } catch (error) {
    if (error.code !== "resource_missing") throw error;
  }
}

// Stands in for Stripe while the tests run: the few answers Verso asks for, a
// payment page with a Pay button, a portal with a Cancel button, and signed
// events sent to the app. No money, no account and no network. The shapes
// follow API version 2026-12-16.endive. Started by playwright.config.ts, and by
// the unit tests through startStripe().
import { createHmac } from "node:crypto";
import { createServer } from "node:http";

const YEAR = 365 * 24 * 60 * 60;
const now = () => Math.floor(Date.now() / 1000);

/** The header Stripe signs an event with. */
export const signature = (payload, secret, at = now()) =>
  `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${payload}`).digest("hex")}`;

export async function startStripe({ port = 0, webhook = null, secret = "whsec_test" } = {}) {
  const customers = new Map();
  const sessions = new Map();
  const seen = new Map(); // idempotency keys
  const calls = [];
  let n = 0;
  const id = (prefix) => `${prefix}_test_${++n}`;
  const origin = () => `http://localhost:${server.address().port}`;

  const subscribe = (customer, status = "active") => {
    const subscription = {
      id: id("sub"),
      object: "subscription",
      customer,
      status,
      created: now() + n,
      cancel_at: null,
      cancel_at_period_end: false,
      items: { object: "list", data: [{ id: id("si"), current_period_end: now() + YEAR }] },
    };
    customers.get(customer).subscriptions.push(subscription);
    return subscription;
  };
  const send = async (type, object) => {
    if (!webhook) return;
    const payload = JSON.stringify({ id: id("evt"), object: "event", type, data: { object } });
    await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signature(payload, secret) },
      body: payload,
    });
  };

  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const url = new URL(request.url, "http://localhost");
    const form = new URLSearchParams(body);
    const json = (value, status = 200) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    const page = (text, button) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.end(`<!doctype html><title>Stand-in</title><h1>${text}</h1><form method="post"><button>${button}</button></form>`);
    };
    const go = (to) => response.writeHead(303, { location: to }).end();
    const missing = () => json({ error: { type: "invalid_request_error", code: "resource_missing", message: "No such object" } }, 404);

    // The two pages a person sees.
    const [, place, key] = url.pathname.split("/");
    if (place === "favicon.ico") return response.writeHead(204).end();
    if (place === "pay") {
      const session = sessions.get(key);
      if (request.method === "GET") return page("Verso Patron", "Pay");
      const subscription = subscribe(session.customer);
      await send("customer.subscription.created", subscription);
      await send("checkout.session.completed", session);
      return go(session.success_url);
    }
    if (place === "portal") {
      if (request.method === "GET") return page("Your subscription", "Cancel plan");
      const subscription = customers.get(key).subscriptions.at(-1);
      subscription.cancel_at = subscription.items.data[0].current_period_end;
      await send("customer.subscription.updated", subscription);
      return go(url.searchParams.get("back"));
    }

    // The API.
    calls.push({ method: request.method, path: url.pathname, form: Object.fromEntries(form) });
    const once = request.headers["idempotency-key"];
    if (once && seen.has(once)) return json(seen.get(once));
    const created = (value) => {
      if (once) seen.set(once, value);
      return json(value);
    };
    const [, , resource, a, b] = url.pathname.split("/");
    if (request.method === "GET" && resource === "prices")
      return json({ id: a, object: "price", currency: "usd", unit_amount: 1900, recurring: { interval: "year", interval_count: 1 } });
    if (request.method === "POST" && resource === "customers") {
      const customer = { id: id("cus"), object: "customer", email: form.get("email"), subscriptions: [] };
      customers.set(customer.id, customer);
      return created({ id: customer.id, object: "customer" });
    }
    if (request.method === "DELETE" && resource === "customers")
      return customers.delete(a) ? json({ id: a, object: "customer", deleted: true }) : missing();
    if (request.method === "GET" && resource === "subscriptions")
      return json({ object: "list", has_more: false, data: customers.get(url.searchParams.get("customer"))?.subscriptions ?? [] });
    if (request.method === "POST" && resource === "checkout") {
      if (!customers.has(form.get("customer"))) return missing();
      const session = { id: id("cs"), object: "checkout.session", mode: form.get("mode"), customer: form.get("customer"), success_url: form.get("success_url") };
      session.url = `${origin()}/pay/${session.id}`;
      sessions.set(session.id, session);
      return json(session);
    }
    if (request.method === "POST" && resource === "billing_portal" && a === "sessions" && !b)
      return json({ object: "billing_portal.session", url: `${origin()}/portal/${form.get("customer")}?back=${encodeURIComponent(form.get("return_url"))}` });
    return missing();
  });
  await new Promise((resolve) => server.listen(port, resolve));
  return { url: origin(), customers, calls, subscribe, close: () => new Promise((resolve) => (server.closeAllConnections(), server.close(resolve))) };
}

if (process.argv[1] === import.meta.filename) {
  await startStripe({
    port: Number(process.env.STRIPE_PORT),
    webhook: process.env.STRIPE_WEBHOOK,
    secret: process.env.STRIPE_WEBHOOK_SECRET,
  });
}

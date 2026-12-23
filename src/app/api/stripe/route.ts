import type Stripe from "stripe";
import { billing } from "@/lib/billing";
import { db } from "@/lib/db";
import { syncPatron } from "@/lib/domain/patrons.mjs";

export const dynamic = "force-dynamic";

/**
 * Stripe says something changed for a customer. What changed is not read from
 * the event: Stripe is asked how the customer stands now, so an event that is
 * late, repeated or out of order does no harm. Renewals and failed payments
 * arrive as customer.subscription.updated, because they change its status.
 * An answer other than 2xx makes Stripe send the event again.
 */
const WATCHED = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
]);

export async function POST(request: Request) {
  const setup = billing();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!setup || !secret) return new Response("Not found", { status: 404 });

  let event: Stripe.Event;
  try {
    event = await setup.stripe.webhooks.constructEventAsync(
      await request.text(),
      request.headers.get("stripe-signature") ?? "",
      secret,
    );
  } catch {
    return new Response("Bad signature", { status: 400 });
  }

  if (WATCHED.has(event.type)) {
    const { customer } = event.data.object as { customer?: string | { id: string } | null };
    const id = typeof customer === "string" ? customer : customer?.id;
    if (id) await syncPatron(await db(), setup.stripe, id);
  }
  return new Response(null, { status: 204 });
}

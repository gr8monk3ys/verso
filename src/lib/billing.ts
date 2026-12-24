import "server-only";
import Stripe from "stripe";

/**
 * Stripe, when it is set up. Without the two settings there is no paid tier:
 * the pages say nothing about one and nothing can be bought.
 *
 *   STRIPE_SECRET_KEY      a test key: sk_test_… or rk_test_…
 *   STRIPE_PRICE_ID        the yearly price a patron pays
 *   STRIPE_WEBHOOK_SECRET  signs the events sent to /api/stripe
 *   VERSO_STRIPE_URL       tests only: where the stand-in listens
 *
 * A live key is refused, as if payments were not set up. Taking real money is the owner's decision, made by
 * changing this check, and not something a pasted key can do by accident.
 */
let client: Stripe | null = null;

export function billing(): { stripe: Stripe; priceId: string } | null {
  const key = process.env.STRIPE_SECRET_KEY;
  const priceId = process.env.STRIPE_PRICE_ID;
  if (!key || !priceId) return null;
  if (!/^(sk|rk)_test_/.test(key)) {
    console.error("[billing] STRIPE_SECRET_KEY is not a test key; Verso does not take real money yet");
    return null;
  }
  if (!client) {
    const local = process.env.VERSO_STRIPE_URL ? new URL(process.env.VERSO_STRIPE_URL) : null;
    client = new Stripe(key, local ? { host: local.hostname, port: Number(local.port), protocol: "http" } : {});
  }
  return { stripe: client, priceId };
}

let price: { label: string; until: number } | null = null;

/** The price as Stripe has it, like "$19 a year", so the page can never name another. */
export async function priceLabel({ stripe, priceId }: NonNullable<ReturnType<typeof billing>>): Promise<string> {
  if (price && price.until > Date.now()) return price.label;
  const { currency, unit_amount, recurring } = await stripe.prices.retrieve(priceId);
  if (unit_amount == null || !recurring) throw new Error(`${priceId} is not a fixed, recurring price`);
  const digits = new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const value = unit_amount / 10 ** digits;
  const amount = value.toLocaleString("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: Number.isInteger(value) ? 0 : digits,
  });
  price = { label: `${amount} a ${recurring.interval}`, until: Date.now() + 60 * 60 * 1000 };
  return price.label;
}

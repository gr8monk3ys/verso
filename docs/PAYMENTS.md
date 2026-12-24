# Payments

Patrons pay once a year through Stripe's own pages. Verso stores only whether
somebody has paid and until when (`patrons`), and always by asking Stripe how
things stand now (`src/lib/domain/patrons.mjs`).

Without the settings there is no paid tier at all: no page, no link, no
endpoint. With a live key there is none either, because `src/lib/billing.ts`
refuses anything but a test key.

## Try it with nothing but this repo

`npm run test:e2e` starts `e2e/stripe-stand-in.mjs`, which plays Stripe's part.

## Try it against a Stripe sandbox

1. In the sandbox, make a product "Verso Patron" with one yearly price.
2. Make a restricted key that can write customers, checkout sessions and
   customer portal sessions, and read subscriptions and prices.
3. Save the customer portal's settings once, with cancelling at the end of the
   period turned on.
4. Run `stripe listen --forward-to localhost:3000/api/stripe` and note the
   signing secret it prints.
5. Start Verso with `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID` and
   `STRIPE_WEBHOOK_SECRET`. `npm run preflight` says whether they fit together.
6. Pay with card 4242 4242 4242 4242, any later date and any code.

## Before real money (the owner's steps and decision)

- Repeat steps 1 to 3 in live mode, and add an event destination for
  `https://<domain>/api/stripe` with the events in `src/app/api/stripe/route.ts`.
- In Stripe's settings, limit customers to one subscription, and cancel a
  subscription when its payment is disputed. A refund does not end one by
  itself: whoever refunds also cancels.
- Decide about sales tax. Stripe collects none until Stripe Tax is on and the
  business is registered where its customers are.
- Change the check in `src/lib/billing.ts`. A phone app may not sell this
  outside Apple's and Google's own payments; see the plan in `docs/plans/`.

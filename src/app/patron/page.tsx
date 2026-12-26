import Link from "next/link";
import { notFound } from "next/navigation";
import { currentUser } from "@/lib/auth/session";
import { billing, priceLabel } from "@/lib/billing";
import { db } from "@/lib/db";
import { backdropChoices, backdropOf } from "@/lib/domain/patron-extras.mjs";
import { isPatron, patronRecord, syncPatron } from "@/lib/domain/patrons.mjs";
import { displayArtist, displayTitle } from "@/lib/format";
import { patronAction, setBackdropAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Patron — Verso" };

export default async function PatronPage({
  searchParams,
}: {
  searchParams: Promise<{ paid?: string; problem?: string }>;
}) {
  const setup = billing();
  if (!setup) notFound();
  const { paid, problem } = await searchParams;
  const user = await currentUser();
  const store = await db();

  // Back from Stripe: ask now, in case the event has not arrived yet.
  let record = user ? await patronRecord(store, user.id) : undefined;
  if (user && record && paid) {
    await syncPatron(store, setup.stripe, record.customer_id).catch((error: unknown) =>
      console.error("[patron] could not ask Stripe", error),
    );
    record = await patronRecord(store, user.id);
  }
  const patron = user ? await isPatron(store, user.id) : false;
  const price = await priceLabel(setup).catch((error: unknown) => {
    console.error("[patron] could not read the price", error);
    return null;
  });

  return (
    <div className="max-w-prose pb-10">
      <h1 className="display text-4xl md:text-5xl">{patron ? "You are a patron" : "Become a patron"}</h1>
      <p className="mt-2 text-[var(--color-muted)]">
        {patron
          ? "Thank you. You pay for Verso, so it needs no advertising."
          : "Logging, reviews, lists, following and export are free and stay free. Patrons pay for the rest of it."}
      </p>

      {problem && (
        <p role="alert" className="mt-4 text-sm">
          The payment page did not open, and you have not been charged. Try again in a minute.
        </p>
      )}

      {!patron && (
        <>
          <h2 className="section-title mt-8 mb-2">What patrons get</h2>
          <ul className="divide-y divide-[var(--color-line)] border-y rule text-sm">
            <li className="py-3">A work you have logged, across the top of your profile</li>
            <li className="py-3">Your diary counted by century, kind and place, and where you disagree with everyone</li>
            <li className="py-3">A copy of any public list, to make your own</li>
            <li className="py-3">The word Patron beside your name</li>
          </ul>
          {!user ? (
            <Link href="/sign-in?next=/patron" className="btn btn-primary mt-6">
              Sign in to become a patron
            </Link>
          ) : price ? (
            <form action={patronAction} className="mt-6">
              <button className="btn btn-primary">Pay {price}</button>
              <p className="mt-2 text-xs text-[var(--color-muted)]">
                It renews at the same price until you cancel, which you can do here at any time and
                keep what you paid for. Stripe takes the payment; Verso never sees your card.
              </p>
            </form>
          ) : (
            <p role="status" className="mt-6 text-sm">
              Payments are not available right now. Nothing else on Verso is affected.
            </p>
          )}
        </>
      )}

      {patron && user && record && (
        <>
          <section className="mt-8 border-t rule pt-6">
            <h2 className="section-title mb-2">Backdrop</h2>
            <Backdrop userId={user.id} />
          </section>
          <section className="mt-8 border-t rule pt-6 text-sm">
            <h2 className="section-title mb-2">Payment</h2>
            <p>
              {record.status === "past_due"
                ? "Your last payment did not go through. Check your card to keep your patronage."
                : record.cancelling
                  ? `Cancelled. You are a patron until ${record.period_end}.`
                  : `Renews on ${record.period_end}${price ? `, ${price}` : ""}.`}
            </p>
            <form action={patronAction} className="mt-3">
              <button className="btn">Card, receipts and cancelling</button>
            </form>
          </section>
        </>
      )}
    </div>
  );
}

async function Backdrop({ userId }: { userId: number }) {
  const store = await db();
  const choices = await backdropChoices(store, userId);
  if (choices.length === 0) {
    return (
      <p className="text-sm text-[var(--color-muted)]">
        Log a work that has a picture and you can put it across the top of your profile.
      </p>
    );
  }
  return (
    <form action={setBackdropAction} className="flex flex-wrap items-end gap-3">
      <label className="block min-w-0 flex-1">
        <span className="text-sm">A work you have logged</span>
        <select name="work_id" className="field mt-1" defaultValue={(await backdropOf(store, userId))?.id ?? ""}>
          <option value="">None</option>
          {choices.map((work) => (
            <option key={work.id} value={work.id}>
              {displayTitle(work.title)}, {displayArtist(work.artist_display)}
            </option>
          ))}
        </select>
      </label>
      <button className="btn">Save</button>
    </form>
  );
}

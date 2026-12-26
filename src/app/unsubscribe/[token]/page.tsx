import Link from "next/link";
import { unsubscribeAction } from "@/app/unsubscribe/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stop email — Verso", robots: { index: false } };

/**
 * Where the link at the foot of every message lands. Opening it changes
 * nothing, because mail scanners open links; the button does, and needs no
 * session, because the person reading the mail may not be signed in.
 */
export default async function UnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { token } = await params;
  const { done } = await searchParams;

  if (done === "1") {
    return (
      <div className="mx-auto max-w-sm pt-16 text-center">
        <h1 className="display text-4xl md:text-5xl">No more email from Verso.</h1>
        <p className="mt-3 text-sm text-[var(--color-muted)]">
          A password reset still arrives when you ask for one. You can turn mail back on in{" "}
          <Link href="/me/settings" className="underline">
            Settings
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-sm pt-16 text-center">
      <h1 className="display text-4xl md:text-5xl">Stop email from Verso?</h1>
      <p className="mt-3 text-sm text-[var(--color-muted)]">
        This turns off watchlist alerts and the weekly summary for the account this link was sent
        to. Nothing else about the account changes.
      </p>
      <form action={unsubscribeAction} className="mt-6">
        <input type="hidden" name="token" value={token} />
        <button className="btn btn-primary">Stop all email</button>
      </form>
    </div>
  );
}

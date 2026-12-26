import Link from "next/link";
import { confirmMailAction } from "@/app/unsubscribe/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Confirm email — Verso", robots: { index: false } };

/**
 * Where the link in a confirmation message lands. Only someone reading mail at
 * the address gets here, and only the button starts the mail: opening the link
 * changes nothing, because mail scanners open links.
 */
export default async function ConfirmMailPage({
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
        <h1 className="display text-4xl md:text-5xl">Email from Verso is on.</h1>
        <p className="mt-3 text-sm text-[var(--color-muted)]">
          Every message has a link that turns it off again.
        </p>
      </div>
    );
  }
  if (done === "0") {
    return (
      <div className="mx-auto max-w-sm pt-16 text-center">
        <h1 className="display text-4xl md:text-5xl">That link no longer works.</h1>
        <p className="mt-3 text-sm text-[var(--color-muted)]">
          Nothing was turned on. To get a new link, save your email choices again in{" "}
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
      <h1 className="display text-4xl md:text-5xl">Start email from Verso?</h1>
      <p className="mt-3 text-sm text-[var(--color-muted)]">
        A Verso member asked for watchlist alerts or a weekly summary at this address. If that was
        not you, close this page and nothing will be sent.
      </p>
      <form action={confirmMailAction} className="mt-6">
        <input type="hidden" name="token" value={token} />
        <button className="btn btn-primary">Start email</button>
      </form>
    </div>
  );
}

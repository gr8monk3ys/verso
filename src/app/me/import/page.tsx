import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/session";
import { ImportForm } from "@/components/ImportForm";
import { IMPORT_MAX_BYTES, IMPORT_TOO_LARGE } from "@/lib/domain/export-store.mjs";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Import" };

export default async function ImportPage() {
  const user = await currentUser();
  if (!user) redirect("/sign-in");

  return (
    <div className="max-w-prose pb-10">
      <h1 className="display text-2xl">Bring a diary in</h1>
      <p className="mt-3 text-sm text-[var(--color-muted)]">
        Add the sightings from a Verso JSON export to this diary, with their dates, ratings,
        reviews, notes and tags. Each keeps the day it was first logged, and nobody is notified.
        Importing the same file twice adds nothing.
      </p>

      <ImportForm maxBytes={IMPORT_MAX_BYTES} tooLargeMessage={IMPORT_TOO_LARGE} />

      <p className="mt-6 text-xs text-[var(--color-muted)]">
        The file comes from <Link href="/me/export" className="underline">Download JSON</Link> on
        the export page, up to 6 MB. Photos are not in an export, and its lists, watchlist and
        favourites are not imported.
      </p>
    </div>
  );
}

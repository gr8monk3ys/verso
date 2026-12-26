import Link from "next/link";
import { activeVenues } from "@/lib/domain/venues";
import { requireStaff } from "@/lib/auth/staff";

export const dynamic = "force-dynamic";

export default async function InternalIndex() {
  await requireStaff();
  const venues = await activeVenues();

  return (
    <div className="pb-10">
      <h1 className="display text-4xl md:text-5xl">Internal</h1>
      <p className="mt-1 text-sm text-[var(--color-muted)]">
        The pages that decide things rather than show things.
      </p>

      <ul className="mt-6 divide-y divide-[var(--color-line)] border-y rule">
        <li className="py-3">
          <Link href="/internal/metrics" className="display">
            Gates
          </Link>
          <p className="text-xs text-[var(--color-muted)]">
            The §13 thresholds, computed live. V0 does not become V1 until they hold.
          </p>
        </li>
        <li className="py-3">
          <Link href="/internal/moderation" className="display">
            Moderation
          </Link>
          <p className="text-xs text-[var(--color-muted)]">
            Reports and missing-work requests, decided by a person.
          </p>
        </li>
        <li className="py-3">
          <Link href="/internal/reconciliation" className="display">
            Catalogue reconciliation
          </Link>
          <p className="text-xs text-[var(--color-muted)]">
            The human review queue for Wikidata matches the machine wouldn&apos;t take.
          </p>
        </li>
        {venues.filter((venue) => venue.sighting_count > 0).map((venue) => (
          <li key={venue.id} className="py-3">
            <Link href={`/internal/venue/${venue.slug}`} className="display">
              {venue.name} — institutional view
            </Link>
            <p className="text-xs text-[var(--color-muted)]">
              Attention analytics under the anonymisation policy.
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

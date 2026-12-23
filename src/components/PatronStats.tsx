import Link from "next/link";
import { Stars } from "@/components/Stars";
import { centuryName } from "@/lib/domain/patron-extras.mjs";
import type { patronStats } from "@/lib/domain/patron-extras.mjs";
import { displayArtist, displayTitle } from "@/lib/format";

function Bars({ title, rows }: { title: string; rows: { name: string; n: number }[] }) {
  if (rows.length === 0) return null;
  const most = Math.max(...rows.map((row) => row.n));
  return (
    <section className="mt-8">
      <h2 className="section-title mb-2">{title}</h2>
      <ul className="space-y-1 text-sm">
        {rows.map((row) => (
          <li key={row.name} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2">
            <span className="truncate">{row.name}</span>
            <span className="h-2 bg-[var(--color-stamp)]/70" style={{ width: `${(row.n / most) * 100}%` }} aria-hidden />
            <span className="text-[var(--color-muted)]">{row.n}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The part of the stats page that patrons pay for. */
export function PatronStats({ stats }: { stats: Awaited<ReturnType<typeof patronStats>> }) {
  return (
    <>
      <Bars
        title="When it was made"
        rows={stats.centuries.map((row: { century: number; n: number }) => ({ name: centuryName(row.century), n: row.n }))}
      />
      <Bars title="What it is" rows={stats.kinds} />
      <Bars title="Where it comes from" rows={stats.cultures} />
      {stats.apart.length > 0 && (
        <section className="mt-8">
          <h2 className="section-title mb-2">Against the crowd</h2>
          <ul className="divide-y divide-[var(--color-line)] border-y rule text-sm">
            {stats.apart.map((work: { slug: string; title: string; artist_display: string; mine: number; others: number }) => (
              <li key={work.slug} className="py-2">
                <Link href={`/work/${work.slug}`} className="block truncate">
                  {displayTitle(work.title)}{" "}
                  <span className="text-[var(--color-muted)]">{displayArtist(work.artist_display)}</span>
                </Link>
                <span className="flex flex-wrap items-center gap-x-4 text-xs text-[var(--color-muted)]">
                  <span className="flex items-center gap-1">
                    This diary <Stars value={Math.round(work.mine)} />
                  </span>
                  <span className="flex items-center gap-1">
                    Everyone else <Stars value={Math.round(work.others)} />
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signInPath } from "@/lib/auth/sign-in-path";

type NavUser = { handle: string; display_name: string } | null;

// Six, with Log in the middle so it stays under the thumb on the mobile bar.
// Popular earns a slot because every other route into the catalogue requires
// already knowing what you are looking for.
const ITEMS = [
  { href: "/", label: "Feed", icon: "M4 5h16v14H4z M8 9h8 M8 13h8" },
  { href: "/popular", label: "Popular", icon: "M4 19V9 M10 19V5 M16 19v-7 M22 19H2" },
  { href: "/capture", label: "Log", icon: "M12 5v14 M5 12h14", primary: true },
  { href: "/search", label: "Search", icon: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M16 16l5 5" },
  { href: "/me/queue", label: "To rate", icon: "M12 4l2.5 5.2 5.5.8-4 4 .9 5.7L12 17l-4.9 2.7.9-5.7-4-4 5.5-.8z" },
  { href: "/me", label: "You", icon: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M4 21c.8-4 4-6 8-6s7.2 2 8 6" },
];

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      <path d={path} />
    </svg>
  );
}

export function Nav({
  user,
  unread,
  unrated,
}: {
  user: NavUser;
  unread: number;
  unrated: number;
}) {
  const pathname = usePathname();
  // "/me" has to match exactly or it also lights up on "/me/queue", which sits
  // next to it in the bar — two tabs highlighted at once reads as a bug.
  const EXACT = new Set(["/", "/me"]);
  const isActive = (href: string) =>
    EXACT.has(href) ? pathname === href : pathname.startsWith(href);

  return (
    <>
      <header className="sticky top-0 z-20 border-b rule bg-[var(--color-wall)]">
        <div className="mx-auto flex max-w-6xl items-center gap-8 px-4 py-3 md:px-8 md:py-4">
          <Link href="/" className="display text-2xl !tracking-[0.08em]">
            VERSO
          </Link>

          {user && (
            <div className="hidden items-center gap-6 text-sm md:flex">
              {ITEMS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={
                    item.primary
                      ? "btn btn-primary order-last px-4 py-1.5"
                      : isActive(item.href)
                        ? "font-semibold underline decoration-[var(--color-gilt)] decoration-2 underline-offset-8"
                        : "text-[var(--color-muted)] hover:text-[var(--color-ink)]"
                  }
                >
                  {item.label}
                  {item.href === "/me/queue" && unrated > 0 && (
                    <span className="ml-1.5 tabular-nums">{unrated}</span>
                  )}
                </Link>
              ))}
            </div>
          )}

          {user ? (
            <nav className="ml-auto flex items-center gap-5 text-sm">
              <Link
                href="/notifications"
                className="relative hover:underline"
              >
                Alerts
                {unread > 0 && (
                  <span className="absolute -right-3 -top-2 rounded-full bg-[var(--color-gilt)] px-1.5 text-[10px] font-semibold text-[var(--color-wall)]">
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </Link>
              <Link
                href={`/u/${user.handle}`}
                className="hidden hover:underline md:inline"
              >
                @{user.handle}
              </Link>
            </nav>
          ) : (
            <nav className="ml-auto flex items-center gap-5 text-sm">
              <Link href="/search" className="hover:underline">
                Catalogue
              </Link>
              <Link
                // Back to this page afterwards, unless this page is itself part of signing in.
                href={signInPath(/^\/(sign-|forgot|reset)/.test(pathname) ? "/" : pathname)}
                className="btn px-3 py-1.5 text-sm"
              >
                Sign in
              </Link>
            </nav>
          )}
        </div>
      </header>

      {/* Mobile: the log button sits in the thumb's path, because §9.1's target
          is ten seconds one-handed. */}
      {user && (
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t rule bg-[var(--color-wall)] pb-[env(safe-area-inset-bottom)] md:hidden">
          <div className="mx-auto flex max-w-3xl items-stretch justify-around">
            {ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] ${
                  isActive(item.href) ? "font-semibold" : "text-[var(--color-muted)]"
                }`}
              >
                <span
                  className={
                    item.primary
                      ? "flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-ink)] text-[var(--color-wall)]"
                      : "flex h-9 items-center"
                  }
                >
                  <Icon path={item.icon} />
                </span>
                <span>
                  {item.label}
                  {item.href === "/me/queue" && unrated > 0 ? ` ${unrated}` : ""}
                </span>
              </Link>
            ))}
          </div>
        </nav>
      )}
    </>
  );
}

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
      <header className="bar sticky top-0 z-20 shadow-[0_2px_6px_rgb(50_30_10/0.35)]">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <Link href="/" className="display text-2xl font-bold tracking-[0.06em]">
            VERSO
          </Link>

          {user ? (
            <nav className="flex items-center gap-4 text-sm">
              <Link
                href="/notifications"
                className="relative hover:underline"
              >
                Alerts
                {unread > 0 && (
                  <span className="absolute -right-3 -top-2 rounded-full bg-[var(--color-stamp)] px-1.5 text-[10px] font-semibold text-[var(--color-label)]">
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
            <nav className="flex items-center gap-4 text-sm">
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

        {user && (
          <div className="mx-auto hidden max-w-3xl gap-6 px-4 pb-2 text-sm md:flex">
            {ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={
                  isActive(item.href)
                    ? "border-b-2 border-[var(--color-ink)] pb-1 font-semibold"
                    : "pb-1 hover:underline"
                }
              >
                {item.label}
                {item.href === "/me/queue" && unrated > 0 && (
                  <span className="ml-1 font-semibold">{unrated}</span>
                )}
              </Link>
            ))}
          </div>
        )}
      </header>

      {/* Mobile: the log button sits in the thumb's path, because §9.1's target
          is ten seconds one-handed. */}
      {user && (
        <nav className="bar fixed inset-x-0 bottom-0 z-30 pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_6px_rgb(50_30_10/0.35)] md:hidden">
          <div className="mx-auto flex max-w-3xl items-stretch justify-around">
            {ITEMS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] ${
                  isActive(item.href) ? "font-semibold" : ""
                }`}
              >
                <span
                  className={
                    item.primary
                      ? "flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-ink)] text-[var(--color-label)]"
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

"use client";

/** The service worker keeps the pages it has seen here (public/sw.js). */
const PAGES = "verso-pages";
const LAST = "verso-account";

/**
 * Empties the pages kept for offline when somebody else is signed in than last
 * time, or nobody is: they were drawn for one person, and the device may be
 * shared. The screens that work with no signal are fetched again for whoever
 * is here now.
 */
export async function forgetPagesOfOthers(userId: number | null) {
  if (!("caches" in window)) return;
  const now = String(userId ?? "");
  try {
    if ((localStorage.getItem(LAST) ?? "") === now) return;
    await caches.delete(PAGES);
    localStorage.setItem(LAST, now);
    const pages = await caches.open(PAGES);
    await pages.addAll(userId == null ? ["/offline"] : ["/", "/capture", "/search", "/offline"]);
  } catch {
    // Storage is refused or the signal went. The mark is only set once the pages are gone.
  }
}

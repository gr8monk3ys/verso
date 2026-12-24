/** The sign-in page's address for a visitor who should come back to `next` afterwards. */
export const signInPath = (next: string) =>
  next === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`;

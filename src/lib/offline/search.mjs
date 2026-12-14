/**
 * Search the venue list kept on the device. Every word has to appear somewhere
 * in the title or artist, and a title that is the query, starts with it or
 * contains it comes first, in that order: short words sit inside thousands of
 * other entries ("the actor" is in "The Sèvres Manufactory"), and the first
 * few of those in list order used to be all anyone saw.
 *
 * @template {{title: string, haystack: string}} W
 * @param {W[]} works in the order to show them
 * @param {string} query
 * @param {number} [limit]
 * @returns {W[]}
 */
export function searchOffline(works, query, limit = 20) {
  const needle = query.trim().toLowerCase();
  if (!needle) return works.slice(0, limit);
  const tokens = needle.split(/\s+/);
  const closeness = (/** @type {W} */ work) => {
    const title = work.title.toLowerCase();
    if (title === needle) return 0;
    if (title.startsWith(needle)) return 1;
    return title.includes(needle) ? 2 : 3;
  };
  return works
    .filter((work) => tokens.every((token) => work.haystack.includes(token)))
    .map((work) => ({ work, rank: closeness(work) }))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((entry) => entry.work);
}

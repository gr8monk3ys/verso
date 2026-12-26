/**
 * The accounts `npm run db:demo` made, for the sign-in page to offer.
 *
 * Read from the marks the seed leaves: the dataset row in `meta`, and an address
 * at example.test made from the handle. A member's own account matches neither.
 * A production build offers nobody, whatever its database holds.
 *
 * @param {(sql: string) => Promise<{ handle: string }[]>} all
 */
export async function demoAccounts(all) {
  if (process.env.NODE_ENV === "production") return [];
  return all(
    `SELECT handle FROM users
      WHERE email = handle || '@example.test'
        AND EXISTS (SELECT 1 FROM meta WHERE key = 'dataset' AND value = 'demo')
      ORDER BY id LIMIT 6`,
  );
}

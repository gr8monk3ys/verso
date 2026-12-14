/**
 * Whether `value` is a real day ('YYYY-MM-DD') or a real time on one
 * ('YYYY-MM-DD HH:MM:SS'), the two forms dates are stored in. They are stored
 * as text and cast by every feed and count that reads them, so one impossible
 * value (30 February) would make those queries fail for everyone.
 *
 * @param {string} value
 */
export function isRealTime(value) {
  if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}:\d{2})?$/.test(value)) return false;
  const time = new Date(`${value.length === 10 ? `${value}T00:00:00` : value.replace(" ", "T")}Z`);
  // Postgres has no year 0, and nobody alive logged a visit before 1900.
  return (
    value >= "1900" &&
    !Number.isNaN(time.getTime()) &&
    time.toISOString().replace("T", " ").startsWith(value)
  );
}

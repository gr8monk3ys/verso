/**
 * Writing many rows in a few statements. The database is a network round trip
 * away in production: the catalogue is about 90,000 rows, which is an hour of
 * waiting one row at a time.
 */

const ROWS_PER_STATEMENT = 2000;

/** @param {any[]} rows */
function* chunks(rows) {
  for (let at = 0; at < rows.length; at += ROWS_PER_STATEMENT) yield rows.slice(at, at + ROWS_PER_STATEMENT);
}

/**
 * Insert rows, given as objects that all have the same columns. Table and
 * column names go into the statement as they are, so they are the caller's own.
 *
 * @param {any} db
 * @param {string} table
 * @param {Record<string, unknown>[]} rows
 * @param {string} [onConflict] e.g. "ON CONFLICT DO NOTHING"
 */
export async function insertMany(db, table, rows, onConflict = "") {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]).join(", ");
  const insert = db.prepare(
    `INSERT INTO ${table} (${columns})
     SELECT ${columns} FROM json_populate_recordset(NULL::${table}, ?) ${onConflict}`,
  );
  for (const some of chunks(rows)) await insert.run(JSON.stringify(some));
}

/**
 * Update rows by id. `set` reads the new values from `new`.
 *
 * @param {any} db
 * @param {string} table
 * @param {Record<string, unknown>[]} rows each with its id
 * @param {string} set e.g. "fame = new.fame"
 */
export async function updateMany(db, table, rows, set) {
  const update = db.prepare(
    `UPDATE ${table} SET ${set} FROM json_populate_recordset(NULL::${table}, ?) new WHERE ${table}.id = new.id`,
  );
  for (const some of chunks(rows)) await update.run(JSON.stringify(some));
}

/**
 * Take ids for rows not written yet, so what points at them can be made first.
 *
 * @param {any} db
 * @param {string} table
 * @param {number} count
 * @returns {Promise<number[]>} in ascending order
 */
export async function takeIds(db, table, count) {
  const rows = await db
    .prepare("SELECT nextval(pg_get_serial_sequence(?, 'id')) AS id FROM generate_series(1, ?::int)")
    .all(table, count);
  return rows.map((row) => row.id);
}

/**
 * Search beyond the catalogue: people, lists and reviews, and the query
 * builder the catalogue search shares. Every function takes an open database
 * handle and the viewer, because what may be found depends on who is asking.
 */
import { PUBLIC_SIGHTINGS, notBlocked } from "./sighting-store.mjs";

/** Lower case, without accents: how both a query and the stored text are compared. */
function fold(text) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** The same folding in SQL, for a text column. */
const folded = (column) =>
  `lower(regexp_replace(normalize(${column}, NFD), '[\\u0300-\\u036f]', '', 'g'))`;

// A title is catalogued with or without its article, and people type either.
const ARTICLES = new Set(["the", "a", "an", "le", "la", "les", "der", "die", "das", "el", "il"]);

/**
 * The words of a query, folded. Anything that is syntax to the search engine
 * is dropped, and so are control characters (Postgres refuses a NUL), so
 * whatever is typed is a search and never an error.
 *
 * @param {string} input
 * @returns {string[]}
 */
export function searchTerms(input) {
  const tokens = fold(input)
    .replace(/["&|!():*'\\<>\p{Cc}]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);
  return tokens.length > 1 && ARTICLES.has(tokens[0]) ? tokens.slice(1) : tokens;
}

/**
 * A query for the catalogue's full-text column: every word, as a prefix, so
 * `van gogh sun` behaves like an incremental search.
 *
 * @param {string} input
 * @returns {string | null} null when nothing searchable was typed
 */
export function ftsQuery(input) {
  const terms = searchTerms(input);
  return terms.length ? terms.map((term) => `${term}:*`).join(" & ") : null;
}

/** The catalogue match on `works w`; takes the ftsQuery string. */
export const WORK_MATCH = "w.search_text @@ to_tsquery('simple', ?)";

/** Every term somewhere in the text, accents aside; binds one parameter per term. */
export const containsAll = (text, terms) => terms.map(() => `position(? in ${folded(text)}) > 0`).join(" AND ");

/**
 * @param {any} db
 * @param {number | null} viewerId null when signed out
 * @param {string} query
 * @param {number} [limit]
 * @returns {Promise<{id: number, handle: string, display_name: string, bio: string}[]>}
 */
export async function searchPeople(db, viewerId, query, limit = 5) {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  return db
    .prepare(
      `SELECT u.id, u.handle, u.display_name, u.bio
         FROM users u
        WHERE u.is_private = 0 AND ${notBlocked("u.id")}
          AND ${containsAll("u.handle || ' ' || u.display_name", terms)}
        ORDER BY u.handle
        LIMIT ?`,
    )
    .all(viewerId, viewerId, ...terms, limit);
}

/**
 * @param {any} db
 * @param {number | null} viewerId
 * @param {string} query
 * @param {number} [limit]
 * @returns {Promise<{id: number, slug: string, title: string, handle: string, display_name: string, item_count: number}[]>}
 */
export async function searchLists(db, viewerId, query, limit = 5) {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  return db
    .prepare(
      `SELECT l.id, l.slug, l.title, u.handle, u.display_name,
              (SELECT COUNT(*) FROM list_items i WHERE i.list_id = l.id) AS item_count
         FROM lists l JOIN users u ON u.id = l.user_id
        WHERE l.is_public = 1 AND u.is_private = 0 AND ${notBlocked("l.user_id")}
          AND ${containsAll("l.title || ' ' || l.description", terms)}
        ORDER BY l.updated_at DESC, l.id DESC
        LIMIT ?`,
    )
    .all(viewerId, viewerId, ...terms, limit);
}

/**
 * Reviews by what they say.
 * shortcut: reads every public review to match; past about a hundred thousand sightings give reviews a full-text column like the works have.
 *
 * @param {any} db
 * @param {number | null} viewerId
 * @param {string} query
 * @param {number} [limit]
 * @returns {Promise<{id: number, review: string, rating: number | null, handle: string, display_name: string, work_slug: string, work_title: string}[]>}
 */
export async function searchReviews(db, viewerId, query, limit = 5) {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  return db
    .prepare(
      `SELECT s.id, s.review, s.rating, u.handle, u.display_name,
              w.slug AS work_slug, w.title AS work_title
         FROM ${PUBLIC_SIGHTINGS} s
         JOIN users u ON u.id = s.user_id
         JOIN works w ON w.id = s.work_id
        WHERE s.review IS NOT NULL AND ${notBlocked("s.user_id")}
          AND ${containsAll("s.review", terms)}
        ORDER BY s.created_at DESC, s.id DESC
        LIMIT ?`,
    )
    .all(viewerId, viewerId, ...terms, limit);
}

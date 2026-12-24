// The local part allows what addresses in real use contain and nothing a mail
// provider treats as structure: no comma, semicolon, space, quote or angle bracket.
const PLAIN =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * An email address as Verso stores and mails it: exactly one bare
 * `local@domain`, trimmed and lower-cased, or null when the text is anything
 * else. A list, a display name or a line break would let one stored "address"
 * reach several people, one of whom could then confirm mail for the others.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export function plainAddress(value) {
  const address = String(value ?? "").trim().toLowerCase();
  return address.length <= 254 && PLAIN.test(address) ? address : null;
}

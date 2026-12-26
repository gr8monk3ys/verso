/**
 * The words nobody can post on Verso: slurs with no other use, starred out of
 * whatever a member writes for others to read. Masked rather than refused, so a
 * review written with no signal is never stuck on a phone. Everything milder is
 * for the report queue and a person (moderation.mjs).
 *
 * Kept as hashes, because this file is public. To add one, put its line here:
 *   node -e 'console.log(crypto.createHash("sha256").update(process.argv[1]).digest("hex").slice(0,16))' word
 * One word, singular, lowercase. Leave out a word that a title, a name or a place
 * also uses.
 */
import { createHash } from "node:crypto";

const MASKED = new Set([
  "08a841e996781e9e",
  "120f6e5b4ea32f65",
  "12e6274e4309293e",
  "16ea09fc78ca83ca",
  "22fc75e65a0e9d34",
  "333f7618092958c7",
  "33740da8a87dc7de",
  "58d5ed002eca1b4f",
  "6d1833779e389477",
  "70e4043b678ff365",
  "74e511a71a007176",
  "8cc9349a626e48d3",
  "8f5083e3e5c7dc89",
  "98b52c4b6b7d1f48",
  "c3de533e9b7fe63b",
  "cc02032349c833ac",
  "dc675e448132fd2a",
  "e742d17ff490c87e",
  "eef3bd091670c344",
  "f76db40040513a9e",
]);

const LOOKS_LIKE = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t" };

function isListed(token, words) {
  const plain = token
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[013457]/g, (digit) => LOOKS_LIKE[digit])
    .replace(/(.)\1{2,}/gu, "$1");
  return [plain, plain.replace(/s$/, "")].some((word) =>
    words.has(createHash("sha256").update(word).digest("hex").slice(0, 16)),
  );
}

/** @param {string | null | undefined} text @param {Set<string>} [words] */
export const maskWords = (text, words = MASKED) =>
  String(text ?? "").replace(/[\p{L}\p{N}\p{M}]+/gu, (token) => (isListed(token, words) ? "***" : token));

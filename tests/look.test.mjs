import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

function colour(name) {
  const hex = css.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))?.[1];
  assert.ok(hex, `globals.css has no --color-${name}`);
  return hex;
}

/** WCAG 2 contrast between two colours. */
function contrast(a, b) {
  const light = (hex) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const c = parseInt(hex.slice(at, at + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Every pair the interface sets as words, and the edges a control is found by.
const PAIRS = [
  ["ink", "wall", 4.5],
  ["ink", "panel", 4.5],
  ["ink", "field", 4.5],
  ["muted", "wall", 4.5],
  ["muted", "panel", 4.5],
  ["muted", "field", 4.5],
  ["gilt", "wall", 4.5],
  ["gilt", "panel", 4.5],
  // The words on the main button and on a count.
  ["wall", "ink", 4.5],
  ["wall", "gilt", 4.5],
  ["edge", "wall", 3],
  ["edge", "panel", 3],
];

for (const [front, back, least] of PAIRS) {
  test(`${front} on ${back} can be read`, () => {
    const got = contrast(colour(front), colour(back));
    assert.ok(got >= least, `${front} on ${back} is ${got.toFixed(2)}:1, needs ${least}:1`);
  });
}

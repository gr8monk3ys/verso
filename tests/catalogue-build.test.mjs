import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { worksOnView } from "../scripts/ingest/aic.mjs";
import { runAll } from "../scripts/ingest/build.mjs";
import { remembered } from "../scripts/lib/polite-fetch.mjs";

function scratch(t) {
  const directory = mkdtempSync(path.join(tmpdir(), "verso-build-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

/** Fields as the museum's file had them on 2026-12-20. */
const dragon = {
  id: 129, title: "Articulated Dragon", artist_title: "School of Myochin", artist_display: "School of Myochin\nJapanese",
  date_display: "c. 1880", date_start: 1870, date_end: 1890, medium_display: "Wrought iron", classification_title: "iron",
  place_of_origin: "Japan", main_reference_number: "1888.146", is_public_domain: true, is_on_view: true,
  gallery_title: "Gallery 108", image_id: "24f95cb3-6020-6476-806e-dfd00e9c4369",
};

/** The museum's archive in small, cut into pieces that fall anywhere, as a pipe does. */
function archive(directory, artworks, { cut = 0 } = {}) {
  const root = path.join(directory, "artic-api-data", "json");
  for (const kind of ["artworks", "agents"]) mkdirSync(path.join(root, kind), { recursive: true });
  for (const item of artworks) writeFileSync(path.join(root, "artworks", `${item.id}.json`), JSON.stringify(item, null, 4));
  writeFileSync(path.join(root, "agents", "7.json"), JSON.stringify({ id: 7, title: "Not a work", is_on_view: true }));
  const whole = execFileSync("tar", ["-cf", "-", "-C", directory, "artic-api-data"], { maxBuffer: 64e6 });
  const bytes = whole.subarray(0, cut || whole.length);
  return (async function* () {
    for (let at = 0; at < bytes.length; at += 777) yield bytes.subarray(at, at + 777);
  })();
}

test("Chicago's works on view are read out of the museum's archive", async (t) => {
  const records = await worksOnView(
    archive(scratch(t), [
      dragon,
      { ...dragon, id: 40, title: "In storage", is_on_view: false },
      { ...dragon, id: 50, title: "Nighthawks", is_public_domain: false },
      { ...dragon, id: 60, title: "Jar", artist_title: null, artist_display: "Tuareg\nMauritania" },
      ...Array.from({ length: 1200 }, (_, n) => ({ ...dragon, id: 1000 + n })),
    ]),
  );
  assert.equal(records.length, 1203, "more than the 1,000 a search would give");
  const [nighthawks, jar, first] = records;
  assert.equal(nighthawks.imageUrl, null, "no picture of a work in copyright");
  assert.deepEqual([jar.artistDisplay, jar.culture], ["", "Tuareg, Mauritania"], "a people is not an artist");
  assert.equal(first.sourceId, "129");
  assert.equal(first.gallery, "Gallery 108");
  assert.match(first.imageUrl, /^https:\/\/www\.artic\.edu\/iiif\/2\/24f95cb3-/);
});

test("half an archive is an error, not a short catalogue", async (t) => {
  await assert.rejects(worksOnView(archive(scratch(t), [dragon], { cut: 3000 })), /ends too early/);
});

test("answers are kept, and a half-written one is asked for again", async (t) => {
  const directory = scratch(t);
  let calls = 0;
  const get = remembered(async (url, init) => ({ n: ++calls, body: init.body }), directory);
  assert.equal((await get("https://a.example", { body: "one" })).n, 1);
  assert.equal((await get("https://a.example", { body: "one" })).n, 1);
  assert.equal((await get("https://a.example", { body: "two" })).n, 2);
  for (const file of execFileSync("ls", [directory], { encoding: "utf8" }).trim().split("\n")) {
    writeFileSync(path.join(directory, file), '{"n":');
  }
  assert.equal((await get("https://a.example", { body: "one" })).n, 3);
});

test("a source that fails does not stop the others", async (t) => {
  const directory = scratch(t);
  const bad = path.join(directory, "bad.mjs");
  const good = path.join(directory, "good.mjs");
  const written = path.join(directory, "written");
  writeFileSync(bad, "process.exit(1)");
  writeFileSync(good, `setTimeout(() => (await import("node:fs")).writeFileSync(${JSON.stringify(written)}, "yes"), 200)`.replace("() =>", "async () =>"));
  assert.deepEqual(await runAll([bad, good]), [bad]);
  assert.equal(execFileSync("cat", [written], { encoding: "utf8" }), "yes");
});

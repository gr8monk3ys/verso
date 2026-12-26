import { test } from "node:test";
import assert from "node:assert/strict";
import { picture } from "../src/core/picture.ts";

test("the app gives its name to Wikimedia, which asks for one, and not to Chicago, which refuses it", () => {
  for (const uri of ["https://upload.wikimedia.org/a.jpg", "https://thumb.wikimedia.org/a.jpg"]) {
    assert.match(picture(uri).headers?.["User-Agent"] ?? "", /^Verso\//);
  }
  for (const uri of ["https://www.artic.edu/iiif/2/a/full/843,/0/default.jpg", "https://images.metmuseum.org/a.jpg", "http://localhost:3187/api/media/a"]) {
    assert.deepEqual(picture(uri), { uri });
  }
});

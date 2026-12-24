import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { preparePhoto } from "../src/lib/photo.mjs";

const picture = (width, height) =>
  sharp({ create: { width, height, channels: 3, background: "#884422" } });

test("a photo is kept without the place and time the phone wrote into it", async () => {
  const fromPhone = await picture(300, 200)
    .withExif({ IFD0: { Model: "Phone" }, IFD3: { GPSLatitude: "40/1 46/1 45/1", GPSLatitudeRef: "N" } })
    .jpeg()
    .toBuffer();
  assert.ok((await sharp(fromPhone).metadata()).exif, "the photo going in carries metadata");

  const kept = await sharp(await preparePhoto(fromPhone)).metadata();
  assert.equal(kept.exif, undefined);
  assert.equal(kept.xmp, undefined);
  assert.equal(kept.iptc, undefined);
});

test("a photo taken sideways is kept upright, and a large one is made smaller", async () => {
  const sideways = await picture(4000, 3000).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const kept = await sharp(await preparePhoto(sideways)).metadata();
  assert.deepEqual([kept.width, kept.height], [1500, 2000]);
});

test("a small photo keeps its size, whichever kind it is", async () => {
  for (const kind of ["png", "webp", "jpeg"]) {
    const kept = await sharp(await preparePhoto(await picture(40, 30).toFormat(kind).toBuffer())).metadata();
    assert.deepEqual([kept.format, kept.width, kept.height], ["jpeg", 40, 30]);
  }
});

test("a file that only starts like a photo is refused", async () => {
  assert.equal(await preparePhoto(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])), null);
});

test("a photo with a harmless fault in it, as some phones write, is kept", async () => {
  const good = await picture(300, 200).jpeg().toBuffer();
  // Some Samsung cameras give the wrong end of the spectral range in the scan header; viewers ignore it.
  const scan = good.indexOf(Buffer.from([0xff, 0xda]));
  const faulty = Buffer.from(good);
  faulty[scan + 2 + good.readUInt16BE(scan + 2) - 2] = 0;
  await assert.rejects(sharp(faulty).toBuffer(), "sharp refuses it unless told otherwise");
  const kept = await sharp(await preparePhoto(faulty)).metadata();
  assert.deepEqual([kept.width, kept.height], [300, 200]);
});

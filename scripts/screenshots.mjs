#!/usr/bin/env node
/**
 * Turns the pictures e2e/look.spec.ts took (ui-evidence/, or CI's artifact of
 * that name unpacked there) into the small ones kept in docs/screenshots.
 */
import { mkdir, readdir } from "node:fs/promises";
import sharp from "sharp";

const FROM = "ui-evidence";
const TO = "docs/screenshots";

const pictures = (await readdir(FROM)).filter((name) => name.endsWith(".png"));
if (!pictures.length) throw new Error(`no pictures in ${FROM}`);
await mkdir(TO, { recursive: true });
for (const name of pictures) {
  // A very long page is cut: WebP holds 16,383 pixels, and nobody reads that far down.
  const picture = sharp(`${FROM}/${name}`).resize({ width: name.startsWith("phone") ? 720 : 1280, withoutEnlargement: true });
  const { data, info } = await picture.png().toBuffer({ resolveWithObject: true });
  await sharp(data)
    .extract({ left: 0, top: 0, width: info.width, height: Math.min(info.height, 5000) })
    .webp({ quality: 78 })
    .toFile(`${TO}/${name.replace(/\.png$/, ".webp")}`);
}
console.log(`${pictures.length} pictures in ${TO}`);

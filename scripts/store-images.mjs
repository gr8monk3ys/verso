/**
 * The pictures the App Store and Google Play ask for, made from the phone
 * screenshots in docs/screenshots/app and written to mobile/store/. The
 * iPhone's come from the finished app, by mobile/store/pictures.sh.
 *
 *   npm run store:images
 *
 * Sizes, from each store's own page (mobile/store/README.md has the links):
 * iPhone 1320x2868 and 1206x2622, Google Play 1080x1920, feature graphic 1024x500, icon 512.
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const OUT = path.join("mobile", "store");
const FONT = path.join("mobile", "node_modules", "@expo-google-fonts", "besley", "600SemiBold", "Besley_600SemiBold.ttf");
const WALL = "#13221c";
const INK = "#f5f2e9";
const EDGE = "#728c7f";

// Apple holds every store page to its 4+ rating, so no nudes here.
const SCREENS = [
  ["06-work", "Log the art you stand in front of"],
  ["13-log", "Pick the museum, then the work"],
  ["03-feed", "See what other people stopped for"],
  ["08-profile", "Every work you have seen, in one place"],
  ["16-numbers", "Find out what you keep going back to"],
];

const words = (text, { width, size, align = "center" }) =>
  sharp({
    text: {
      text: `<span foreground="${INK}">${text}</span>`,
      font: `Besley SemiBold ${size}`,
      fontfile: FONT,
      width,
      align,
      rgba: true,
      dpi: 72,
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });

const canvas = (width, height) => sharp({ create: { width, height, channels: 3, background: WALL } });

async function screenshot({ from, to, title, width, height, shot, size, top }) {
  const heading = await words(title, { width: Math.round(width * 0.76), size });
  const { width: w, height: h } = await sharp(from).metadata();
  const tall = Math.round((shot * h) / w);
  const radius = Math.round(shot * 0.06);
  const corners = (attributes) =>
    Buffer.from(`<svg width="${shot}" height="${tall}"><rect x="1.5" y="1.5" width="${shot - 3}" height="${tall - 3}" rx="${radius}" ${attributes}/></svg>`);
  const phone = await sharp(from)
    .resize(shot, tall, { kernel: "lanczos3" })
    .composite([
      { input: corners('fill="#fff"'), blend: "dest-in" },
      { input: corners(`fill="none" stroke="${EDGE}" stroke-width="3"`) },
    ])
    .png()
    .toBuffer();
  await canvas(width, height)
    .composite([
      { input: heading.data, left: Math.round((width - heading.info.width) / 2), top: Math.round((top - heading.info.height) / 2) },
      { input: phone, left: Math.round((width - shot) / 2), top },
    ])
    .jpeg({ quality: 90, chromaSubsampling: "4:4:4" })
    .toFile(to);
}

const PHONES = [
  { phone: "iphone-17-pro-max", folder: "iphone", width: 1320, height: 2868, shot: 1050, size: 92, top: 500 },
  { phone: "iphone-17", folder: "iphone-smaller", width: 1206, height: 2622, shot: 960, size: 84, top: 456 },
  { phone: "android", folder: "google-play", width: 1080, height: 1920, shot: 700, size: 68, top: 310 },
];

for (const { phone, folder, ...layout } of PHONES) {
  await mkdir(path.join(OUT, folder), { recursive: true });
  for (const [index, [name, title]] of SCREENS.entries()) {
    await screenshot({
      ...layout,
      title,
      from: path.join("docs", "screenshots", "app", phone, `${name}.webp`),
      to: path.join(OUT, folder, `${index + 1}-${name.slice(3)}.jpg`),
    });
  }
}

const mark = (await readFile(path.join("public", "brand", "mark.svg"), "utf8")).replaceAll("currentColor", INK);
const name = await words("Verso", { width: 560, size: 104, align: "left" });
const line = await words("A diary for the art you see", { width: 560, size: 38, align: "left" });
await canvas(1024, 500)
  .composite([
    { input: await sharp(Buffer.from(mark), { density: 300 }).resize(260, 260).png().toBuffer(), left: 110, top: 120 },
    { input: name.data, left: 410, top: 158 },
    { input: line.data, left: 414, top: 158 + name.info.height + 30 },
  ])
  .removeAlpha()
  .png()
  .toFile(path.join(OUT, "google-play", "feature-graphic.png"));

await sharp(path.join("public", "icon-512.png"))
  .ensureAlpha()
  .png({ palette: false })
  .toFile(path.join(OUT, "google-play", "icon.png"));

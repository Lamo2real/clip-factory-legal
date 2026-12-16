// Renders the app icons (PWA, Apple touch, favicons, the platforms' 1024 icon and the desktop app's source) from the
// logo's master SVGs in web/brand/clip-factory (the cut frame, CONTRACTS §102), with Playwright's Chromium. Run with
// `npm run icons` after changing a master; the files are committed. Every size is the master drawn at that size, never
// a scaled bitmap: 16 and 32 px come from their own hand-hinted masters.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const root = join(import.meta.dirname, "..");
const master = (f) => join(root, "brand", "clip-factory", f);
const icons = join(root, "public", "icons");
const brand = join(root, "public", "brand");
mkdirSync(icons, { recursive: true });
mkdirSync(brand, { recursive: true });

/** An .ico of PNG entries (Windows Vista and later, every browser). */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(([size, buf], i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e);
    head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(buf.length, e + 8);
    head.writeUInt32LE(off, e + 12);
    off += buf.length;
  });
  return Buffer.concat([head, ...pngs.map(([, b]) => b)]);
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
/** One master drawn at `size`, written to `file` (or only returned). */
async function png(svg, size, file) {
  const uri = `data:image/svg+xml;base64,${readFileSync(master(svg)).toString("base64")}`;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<!doctype html><body style="margin:0"><img src="${uri}" width="${size}" height="${size}" style="display:block">`);
  await page.locator("img").evaluate((img) => img.decode());
  const buf = await page.screenshot({ omitBackground: true });
  if (file) {
    writeFileSync(file, buf);
    console.log("wrote", file.slice(root.length + 1));
  }
  return buf;
}

// The rounded app icon (any purpose), the maskable one (the mark inside the 40 % safe circle, full bleed), the iPhone
// home-screen one (full bleed: iOS rounds it), the favicons.
await png("icon-app.svg", 192, join(icons, "icon-192.png"));
await png("icon-app.svg", 512, join(icons, "icon-512.png"));
await png("icon-maskable.svg", 512, join(icons, "maskable-512.png"));
await png("icon-touch.svg", 180, join(icons, "apple-touch-icon.png"));
const f16 = await png("favicon-16.svg", 16);
const f32 = await png("favicon-32.svg", 32, join(icons, "favicon-32.png"));
const f48 = await png("tile.svg", 48);
writeFileSync(join(root, "public", "favicon.ico"), ico([[16, f16], [32, f32], [48, f48]]));
console.log("wrote public/favicon.ico");
writeFileSync(join(root, "public", "favicon.svg"), readFileSync(master("favicon-16.svg")));
console.log("wrote public/favicon.svg");
// The square app icon the platforms' developer websites ask for (§17.2): 1024 x 1024, full bleed, no platform logos.
await png("icon-touch.svg", 1024, join(brand, "clip-factory-1024.png"));
// The desktop app's source: the macOS icon (the 824 body on the 1024 canvas, Apple's icon grid). desktop/scripts/
// make-icons.sh turns it into the Tauri set when run by hand; the set itself is committed (desktop/src-tauri/icons).
await png("icon-macos.svg", 1024, join(root, "brand", "clip-factory", "icon-macos-1024.png"));
await browser.close();

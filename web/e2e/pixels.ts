import { inflateSync } from "node:zlib";
import type { Page } from "@playwright/test";

/** A screenshot's pixels (RGBA, row by row), decoded in Node (decodePng) so no PNG library is needed. */
export interface Pixels {
  width: number;
  height: number;
  data: number[];
}

export async function decode(_page: Page, png: Buffer): Promise<Pixels> {
  // Decoded here in Node, never in the page: WebKit on the Linux runner (painted without a GPU) is slow at every round
  // trip into the page, and a scroll check that reads 16 pictures ran out of time doing it. Playwright's screenshots
  // are 8-bit, non-interlaced RGB or RGBA PNGs; the pixels are the same as the browser's own decode.
  return decodePng(png);
}

/** A small PNG decoder for Playwright screenshots (8-bit RGB/RGBA, not interlaced): the same pixels, no page work. */
export function decodePng(png: Buffer): Pixels {
  let at = 8;
  let width = 0;
  let height = 0;
  let type = 6;
  const idat: Buffer[] = [];
  while (at < png.length) {
    const len = png.readUInt32BE(at);
    const kind = png.toString("ascii", at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + len);
    if (kind === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[12] !== 0 || (body[9] !== 6 && body[9] !== 2)) throw new Error("decodePng: only 8-bit RGB/RGBA, not interlaced");
      type = body[9]!;
    } else if (kind === "IDAT") idat.push(body);
    else if (kind === "IEND") break;
    at += 12 + len;
  }
  const bpp = type === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * bpp;
  const cur = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  const data: number[] = new Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]!;
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp]! : 0;
      const b = prev[i]!;
      const c = i >= bpp ? prev[i - bpp]! : 0;
      let v = row[i]!;
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      cur[i] = v & 255;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      data[o] = cur[x * bpp]!;
      data[o + 1] = cur[x * bpp + 1]!;
      data[o + 2] = cur[x * bpp + 2]!;
      data[o + 3] = bpp === 4 ? cur[x * bpp + 3]! : 255;
    }
    prev.set(cur);
  }
  return { width, height, data };
}

/** The relative luminance-ish grey (0..255) of one pixel. */
export function grey(p: Pixels, x: number, y: number): number {
  const i = (y * p.width + x) * 4;
  return 0.2126 * p.data[i]! + 0.7152 * p.data[i + 1]! + 0.0722 * p.data[i + 2]!;
}

/** How busy a picture is: the mean absolute difference between neighbouring pixels (sharp text is high, a blur low). */
export function busyness(p: Pixels): number {
  let sum = 0;
  let n = 0;
  for (let y = 0; y < p.height; y++)
    for (let x = 1; x < p.width; x++) {
      sum += Math.abs(grey(p, x, y) - grey(p, x - 1, y));
      n++;
    }
  return sum / n;
}

/** The mean grey of each row. */
export function rowMeans(p: Pixels): number[] {
  const out: number[] = [];
  for (let y = 0; y < p.height; y++) {
    let s = 0;
    for (let x = 0; x < p.width; x++) s += grey(p, x, y);
    out.push(s / p.width);
  }
  return out;
}

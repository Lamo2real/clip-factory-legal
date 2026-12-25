import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { softClamp, tokenShape, zoomShift } from "../src/lib/liquidGlass.ts";
import { settle, waitLensReady } from "./helpers.ts";
import { decodePng, type Pixels } from "./pixels.ts";

// §63 G12 (owner, 2026-11-30: the lens "should be fixed on the background"): the backdrop is fixed to the window, and a
// glass pane that scrolls slides over it like a magnifying glass over a photo. What a pane shows is, in every frame,
// the part of the backdrop under it at that moment, at the window's own coordinates, magnified round the pane's own
// middle: it never drags along with the cards, lags a step behind or jumps. Checked on Library, Home, Review and
// Clips Funded's dashboard, over a picture with detail everywhere, at scroll steps of many sizes (scrollTo and the
// wheel): the pixels under each pane are matched against the fixed backdrop through the lens's own map
// (lib/liquidGlass.ts: the same map the GPU lens and Chromium's filter draw), and the best match must be where the
// backdrop really is, to a pixel or so. Then every frame of a smooth scroll is timed.
// §115: Clip Factory's cards now show the picture directly, so check the same pixels with no magnification on every
// machine. Clips Funded still bends the picture, with the pixel half there requiring a GPU.

/** A picture with detail everywhere (soft blocks of many colours), so any shift of what a pane shows is measurable.
 * Half the window's size (the page stretches it over the window): small enough for localStorage in every browser. */
function detailPicture(w = 720, h = 450): string {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const cell = 9;
  const cols = Math.ceil(w / cell) + 1;
  const rows = Math.ceil(h / cell) + 1;
  const grid = Array.from({ length: cols * rows }, () => [rnd() * 255, rnd() * 255, rnd() * 255]);
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      // (bilinear between the cells: detail with no hard edges, which a lens's resampling would turn into noise)
      const gx = x / cell;
      const gy = y / cell;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const fx = gx - x0;
      const fy = gy - y0;
      for (let c = 0; c < 3; c++) {
        const v = (i: number, j: number) => grid[j * cols + i]![c]!;
        const top = v(x0, y0) * (1 - fx) + v(x0 + 1, y0) * fx;
        const bottom = v(x0, y0 + 1) * (1 - fx) + v(x0 + 1, y0 + 1) * fx;
        raw[y * (w * 3 + 1) + 1 + x * 3 + c] = Math.round(top * (1 - fy) + bottom * fy);
      }
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, body: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    const tb = Buffer.concat([Buffer.from(type, "ascii"), body]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(tb));
    return Buffer.concat([len, tb, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

const PICTURE = detailPicture();
const BENDS = ".lg-mirrored, .lg-on, .is-liquid";
// Home's hero is a transparent layout wrapper. Its form and next clip have their own white cards.
const CARDS = "main :is(.glass:not(.hero), .newjob, .next-clip)";
const TOKENS = ["--lg-band", "--lg-depth", "--lg-mag", "--lg-zoom", "--lg-barrel"].flatMap((n) => [n, `${n}-clear`]).concat(["--lg-fringe-px", "--lg-fringe", "--lg-spec"]);

interface Pane {
  name: string;
  mirrored: boolean;
  /** the lens's box (window px): the padding box for the GPU copy, the border box for Chromium's filter */
  x: number;
  y: number;
  w: number;
  h: number;
  tokens: Record<string, string>;
}

/** Visible panes with nothing over their middle. For flat cards we measure the outer card and hide its contents. */
async function panes(page: Page, flat = false): Promise<Pane[]> {
  return page.evaluate(
    ({ selector, flat, TOKENS }) =>
      Array.from(document.querySelectorAll<HTMLElement>(selector)).flatMap((el) => {
        if (flat ? el.parentElement?.closest(selector) : el.querySelector(selector)) return [];
        if (el.closest(".sidebar, .st-rail, .setup-todo")) return [];
        const mirrored = el.classList.contains("lg-mirrored");
        const bends = mirrored || /url\(/.test(getComputedStyle(el).backdropFilter || "");
        if (!flat && !bends) return [];
        const r = el.getBoundingClientRect();
        const x = mirrored ? r.left + el.clientLeft : r.left;
        const y = mirrored ? r.top + el.clientTop : r.top;
        const w = mirrored ? el.clientWidth : r.width;
        const h = mirrored ? el.clientHeight : r.height;
        if (w < 140 || h < 100) return [];
        // (its visible part, away from the window's edges, must be its own: nothing lies over it there)
        const top = Math.max(y, 8);
        const bottom = Math.min(y + h, innerHeight - 8);
        if (bottom - top < 90) return [];
        const probes = [
          [x + w / 2, (top + bottom) / 2],
          [x + w * 0.3, top + (bottom - top) * 0.3],
          [x + w * 0.7, top + (bottom - top) * 0.7],
        ];
        if (!probes.every(([px, py]) => document.elementFromPoint(px!, py!)?.closest(selector) === el)) return [];
        const cs = getComputedStyle(el);
        const tokens: Record<string, string> = {};
        for (const t of TOKENS) tokens[t] = cs.getPropertyValue(t);
        return [{ name: String(el.className).split(" ")[0]!, mirrored, x, y, w, h, tokens }];
      }),
    { selector: flat ? CARDS : BENDS, flat, TOKENS },
  );
}

function grey(p: Pixels, x: number, y: number): number {
  const x0 = Math.max(0, Math.min(p.width - 2, Math.floor(x)));
  const y0 = Math.max(0, Math.min(p.height - 2, Math.floor(y)));
  const fx = Math.max(0, Math.min(1, x - x0));
  const fy = Math.max(0, Math.min(1, y - y0));
  const g = (i: number, j: number) => {
    const o = (j * p.width + i) * 4;
    return 0.2126 * p.data[o]! + 0.7152 * p.data[o + 1]! + 0.0722 * p.data[o + 2]!;
  };
  return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy) + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy;
}

/**
 * Where the pane's picture really comes from: the shift (px) of the fixed backdrop that best explains what the pane
 * shows inside its rim, through the lens's own map, and how well it matches (normalised cross-correlation). 0, 0 is
 * locked to the backdrop; a pane that dragged its picture along shows a shift as large as the scroll step.
 */
function drift(shot: Pixels, ref: Pixels, pane: Pane, zoomOn: boolean): { dx: number; dy: number; ncc: number } {
  const cs = { getPropertyValue: (n: string) => pane.tokens[n] ?? "" } as unknown as CSSStyleDeclaration;
  // The flat card samples the same point in the picture. Stay inside its rounded corners.
  const shape = zoomOn ? tokenShape(document_stub, cs, pane.w, pane.h, pane.mirrored) : { band: 18, mag: 0, zoom: 1, barrel: 0 };
  if (!shape) return { dx: 0, dy: 0, ncc: 0 };
  const zoom = zoomOn ? (shape.zoom ?? 1) : 1;
  const barrel = zoomOn ? (shape.barrel ?? 0) : 0;
  const inset = shape.band + 6;
  // (the part inside the rim that shows in the window, at most 260 px across, round its middle)
  const x0 = Math.max(pane.x + inset, 4);
  const x1 = Math.min(pane.x + pane.w - inset, shot.width - 4);
  const y0 = Math.max(pane.y + inset, 12);
  const y1 = Math.min(pane.y + pane.h - inset, shot.height - 12);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const hx = Math.min(130, (x1 - x0) / 2);
  const hy = Math.min(130, (y1 - y0) / 2);
  const pts: { s: number; sx: number; sy: number }[] = [];
  for (let y = cy - hy; y <= cy + hy; y += 4)
    for (let x = cx - hx; x <= cx + hx; x += 4) {
      const px = x - (pane.x + pane.w / 2);
      const py = y - (pane.y + pane.h / 2);
      const [zx, zy] = zoomShift(px, py, pane.w, pane.h, zoom, barrel);
      const [dx, dy] = softClamp(zx - (px / (pane.w / 2)) * shape.mag, zy - (py / (pane.h / 2)) * shape.mag);
      pts.push({ s: grey(shot, x, y), sx: x + dx, sy: y + dy });
    }
  const n = pts.length;
  const ms = pts.reduce((a, p) => a + p.s, 0) / n;
  const vs = Math.sqrt(pts.reduce((a, p) => a + (p.s - ms) ** 2, 0)) || 1;
  const score = (ox: number, oy: number) => {
    const r = pts.map((p) => grey(ref, p.sx + ox, p.sy + oy));
    const mr = r.reduce((a, v) => a + v, 0) / n;
    let cov = 0;
    let vr = 0;
    for (let i = 0; i < n; i++) {
      cov += (pts[i]!.s - ms) * (r[i]! - mr);
      vr += (r[i]! - mr) ** 2;
    }
    return cov / (vs * (Math.sqrt(vr) || 1));
  };
  let best = { dx: 0, dy: 0, ncc: -2 };
  // (coarse, then to the pixel round the best)
  for (let oy = -60; oy <= 60; oy += 3)
    for (let ox = -12; ox <= 12; ox += 3) {
      const s = score(ox, oy);
      if (s > best.ncc) best = { dx: ox, dy: oy, ncc: s };
    }
  const c = best;
  for (let oy = c.dy - 2; oy <= c.dy + 2; oy += 0.5)
    for (let ox = c.dx - 2; ox <= c.dx + 2; ox += 0.5) {
      const s = score(ox, oy);
      if (s > best.ncc) best = { dx: ox, dy: oy, ncc: s };
    }
  return best;
}
// (tokenShape never reads the element)
const document_stub = null as unknown as HTMLElement;

async function shoot(page: Page): Promise<Pixels> {
  return decodePng(await page.screenshot({ scale: "css" }));
}

/** Waits for two of the page's frames (the scroll's own frame, and the one that paints it). */
const frames = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const PAGES: { path: string; app: "clip" | "own" }[] = [
  { path: "/library", app: "clip" },
  { path: "/", app: "clip" },
  { path: "/review", app: "clip" },
  { path: "/stories", app: "own" },
];

test.use({ reducedMotion: "reduce" });
// (one page after another in one worker: the frame times are this page's, not a neighbour's)
test.describe.configure({ mode: "default" });

for (const { path, app } of PAGES)
  test(`${path}: the glass slides over the fixed backdrop while the page scrolls, and every frame is on time`, async ({ page, browser, baseURL }) => {
    await page.addInitScript(
      ({ data, app }) => {
        localStorage.setItem("cf.storiesPreview", "1");
        if (app === "own") {
          localStorage.setItem("cf.stories.picture", data);
          localStorage.setItem("cf.stories.prefs", JSON.stringify({ setupShown: [], more: { "look.mode": "picture" } }));
        } else {
          localStorage.setItem("cf.background", data);
          localStorage.setItem("cf.prefs", JSON.stringify({ backgroundMode: "picture" }));
        }
      },
      { data: PICTURE, app },
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    // Both apps draw flat cards since the light look (§115.3): nothing bends anywhere.
    const flat = app === "clip";
    // Flat cards probe no lens, so ask the app's own check (lib/lensGL.ts) on a page that has one: is there a GPU here?
    let realGpu = false;
    if (flat) {
      // (in a browser session of its own: the app remembers which of its two halves was open last)
      const probe = await browser.newContext({ baseURL });
      const other = await probe.newPage();
      await other.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
      await other.goto("/stories");
      await expect.poll(() => other.evaluate(() => document.documentElement.dataset.lens ?? ""), { timeout: 8000 }).not.toBe("");
      realGpu = await other.evaluate(() => document.documentElement.dataset.lens === "gpu");
      await probe.close();
    }
    await page.goto(path);
    await settle(page);
    if (flat) {
      await waitLensReady(page, 8000);
      expect(await page.evaluate(() => document.documentElement.dataset.lens)).toBeUndefined();
      await expect(page.locator(BENDS)).toHaveCount(0);
      await expect(page.locator(".backdrop.has-image:not(.backdrop--cover)")).toHaveCSS("position", "fixed");
    } else {
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.lens ?? ""), { timeout: 8000 }).not.toBe("");
      await expect(page.locator(BENDS)).toHaveCount(0);
    }
    const max = await page.evaluate(() => document.scrollingElement!.scrollHeight - innerHeight);
    expect(max, "the page scrolls").toBeGreaterThan(300);

    const gpu = (await page.evaluate(() => document.documentElement.dataset.lens)) === "gpu";
    await page.waitForTimeout(500);

    // Every frame of a smooth scroll down and back, timed by the page's own frames. What this machine does while
    // nothing happens is the floor (as nav-smooth.spec.ts). A frame is late past about 20 ms (or a fifth over this
    // machine's own idle frames): the typical frame must be on time, at most half may come late (a test worker beside
    // it), and none may stall. Asserted where a GPU draws the page. Without one (a CI runner repaints the whole
    // window on the CPU, 250 ms a frame and more) the times are only reported.
    const run = () =>
      page.evaluate(
      (max) =>
        new Promise<{ idle: number[]; scroll: number[] }>((done) => {
          const idle: number[] = [];
          const scroll: number[] = [];
          let last = 0;
          let phase = 0;
          let t0 = 0;
          const tick = (now: number) => {
            if (last) (phase === 0 ? idle : scroll).push(now - last);
            last = now;
            if (phase === 0 && idle.length >= 40) {
              phase = 1;
              t0 = now;
            }
            if (phase === 1) {
              // (about 1.6 s down and back at up to 900 px a second, eased)
              const t = Math.min(1, (now - t0) / 1600);
              const along = t < 0.5 ? t * 2 : 2 - t * 2;
              scrollTo(0, Math.round(Math.min(max, 720) * (0.5 - Math.cos(Math.PI * along) / 2)));
              if (t >= 1) return done({ idle, scroll });
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
      max,
    );
    // (the best of up to three runs: a burst of work elsewhere on the machine is not this page's)
    let timing = await run();
    const lateIn = (t: { idle: number[]; scroll: number[] }) => {
      const s = [...t.idle].sort((x, y) => x - y);
      const lim = Math.max(20, s[Math.floor(s.length * 0.9)]! * 1.2);
      return t.scroll.slice(1).filter((g) => g > lim).length / Math.max(1, t.scroll.length - 1);
    };
    for (let i = 0; i < 2 && lateIn(timing) > 0.1; i++) {
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForTimeout(400);
      const again = await run();
      if (lateIn(again) < lateIn(timing)) timing = again;
    }
    const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
    const idleP90 = sorted(timing.idle)[Math.floor(timing.idle.length * 0.9)]!;
    const limit = Math.max(20, idleP90 * 1.2);
    // (the first gap holds the first scroll's own layout; it is the scroll starting, not a frame of it)
    const frameGaps = timing.scroll.slice(1);
    const late = frameGaps.filter((g) => g > limit);
    const worst = Math.max(...frameGaps);
    const report = `idle p90 ${idleP90.toFixed(1)} ms, scroll p50 ${sorted(frameGaps)[frameGaps.length >> 1]!.toFixed(1)} ms, worst ${worst.toFixed(1)} ms, ${late.length} of ${frameGaps.length} over ${limit.toFixed(0)} ms`;
    test.info().annotations.push({ type: "frames", description: report });
    const onGpu = await page.evaluate(() => !!document.querySelector(".lg-mirror__canvas"));
    if (realGpu || onGpu) {
      expect(sorted(frameGaps)[frameGaps.length >> 1]!, `the typical frame during the scroll (${report})`).toBeLessThanOrEqual(limit);
      expect(late.length, `frames during the scroll that came late (${report})`).toBeLessThanOrEqual(Math.ceil(frameGaps.length * 0.5));
      expect(worst, `the latest frame during the scroll (${report})`).toBeLessThanOrEqual(Math.max(120, limit * 5));
    }
    await page.evaluate(() => scrollTo(0, 0));

    // Clips Funded has no pane to measure through: its picture is read directly, with the page's content hidden. It is
    // the same picture at the top and scrolled down, so it stays fixed behind the cards.
    if (!flat) {
      await page.addStyleTag({ content: ".st-main { visibility: hidden !important; } * { caret-color: transparent !important; }" });
      await page.mouse.move(1430, 450);
      await page.waitForTimeout(600);
      const top = await page.screenshot({ scale: "css" });
      await page.evaluate(() => scrollTo(0, 400));
      await frames(page);
      expect(await page.evaluate(() => scrollY), "the page scrolled").toBeGreaterThan(300);
      expect(Buffer.compare(await page.screenshot({ scale: "css" }), top), "the picture stays fixed behind the cards").toBe(0);
      return;
    }
    const surfaces = CARDS;

    // The fixed backdrop alone, from a second page of the same app with every glass pane hidden (the backdrop does not
    // scroll, so one picture serves; hiding the panes on this page would make WebKit drop the pictures its canvases
    // hold until they are drawn again).
    const other = await page.context().newPage();
    await other.setViewportSize({ width: 1440, height: 900 });
    await other.addInitScript((selector) => {
      const add = () => {
        const style = document.createElement("style");
        style.textContent = `${selector}, :is(${selector}) * { visibility: hidden !important; }`;
        document.head.append(style);
      };
      if (document.head) add();
      else document.addEventListener("DOMContentLoaded", add, { once: true });
    }, flat ? "main" : surfaces);
    await other.goto(path);
    await settle(other);
    await other.mouse.move(1430, 450);
    await other.waitForTimeout(600);
    const ref = await shoot(other);
    await other.close();
    // Each pane's words, pictures and controls made clear (never its lens), so what is left is its glass over the backdrop.
    await page.addStyleTag({ content: `:is(${surfaces}) > :not(.lg-mirror) { visibility: hidden !important; } * { caret-color: transparent !important; }` });
    await page.mouse.move(1430, 450);
    await page.waitForTimeout(600);

    const bad: string[] = [];
    const seen: string[] = [];
    let measured = 0;
    const check = async (how: string, bound = 1.5, mirroredOnly = false) => {
      await frames(page);
      const list = (await panes(page, flat)).filter((p) => !mirroredOnly || p.mirrored);
      const shot = await shoot(page);
      const y = await page.evaluate(() => scrollY);
      for (const p of list) {
        const d = drift(shot, ref, p, gpu);
        measured++;
        seen.push(`${how}@${y} ${p.name}: ${d.dx.toFixed(1)},${d.dy.toFixed(1)} (${d.ncc.toFixed(2)})`);
        // (a weak match is a pane partly covered, or with little of the picture showing: it says nothing either way; a picture
        // dragged along by the pane is the same picture shifted, which matches strongly, off by the drag)
        if (d.ncc < 0.9) continue;
        // (Chromium's filter reads a map drawn at half size: a pixel more there)
        const b = flat || p.mirrored ? bound : bound + 1;
        if (Math.abs(d.dx) > b || Math.abs(d.dy) > b) bad.push(`${how} to ${y}: ${p.name} shows the backdrop ${d.dx.toFixed(1)}, ${d.dy.toFixed(1)} px off (match ${d.ncc.toFixed(2)})`);
      }
    };
    await check("start");
    for (const to of [37, 160, 333, 120, 610, 400]) {
      if (to > max) continue;
      await page.evaluate((to) => scrollTo(0, to), to);
      await check("scrollTo");
    }
    await page.evaluate(() => scrollTo(0, 0));
    await page.mouse.move(700, 450);
    for (const dy of [53, 120, 240, -90]) {
      await page.mouse.wheel(0, dy);
      await page.waitForTimeout(120);
      await check("wheel");
    }
    // A frame the screen shows before the page has drawn its glass again: Safari, the iPhone and the Mac app scroll on
    // their own thread, ahead of the page's script. Played here by holding the GPU copy's drawing (it waits while the
    // apps slide past each other, [data-app-slide]) and scrolling a step: each pane slides over its still canvas, so
    // what it shows stays where the backdrop is, off only by the magnifier's own move round the pane's new middle (at
    // most 1 - 1/zoom of the step), never by the whole step (a canvas that scrolled along with its pane).
    if ((await panes(page)).some((p) => p.mirrored)) {
      const step = 24;
      const zoom = Math.max(...(await panes(page)).map((p) => tokenShape(document_stub, { getPropertyValue: (n: string) => p.tokens[n] ?? "" } as unknown as CSSStyleDeclaration, p.w, p.h, p.mirrored)?.zoom ?? 1));
      await page.evaluate(() => scrollTo(0, 200));
      await check("before the hold");
      await page.evaluate(() => {
        const hold = document.createElement("i");
        hold.hidden = true;
        hold.setAttribute("data-app-slide", "e2e");
        document.body.append(hold);
      });
      await frames(page);
      await page.evaluate((step) => scrollTo(0, 200 + step), step);
      await check(`held, ${step} px on`, (1 - 1 / zoom) * step + 1.5, true);
      await page.evaluate(() => document.querySelector("i[data-app-slide='e2e']")?.remove());
      await page.waitForTimeout(300);
      await page.evaluate((step) => scrollTo(0, 200 + 2 * step), step);
      await check("drawn again");
    }
    test.info().annotations.push({ type: "lens", description: seen.join(" | ") });
    expect(bad, `the picture stays fixed behind the cards (${seen.length} looks)`).toEqual([]);
    // (and the matches are real: the picture shows through the panes)
    const strong = seen.filter((s) => Number(/\(([-\d.]+)\)$/.exec(s)?.[1]) >= 0.9).length;
    expect(strong, `panes whose picture was matched (${seen.join(" | ")})`).toBeGreaterThan(Math.min(4, measured / 3));
  });

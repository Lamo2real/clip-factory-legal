import { expect, test, type Page } from "@playwright/test";
import { contrast, GLASS_SMOKE, luminance, type Rgb } from "../src/lib/background.ts";
import { settle } from "./helpers.ts";
import { decode } from "./pixels.ts";

// Real liquid glass in WebKit (CONTRACTS §63, ADR-122): Safari, the iPhone and the Mac app bend a copy of the page's own
// backdrop on the GPU, inside each glass surface (lib/mirrorGlass.ts), and nothing in either app's UI blurs. Run in
// WebKit (playwright.config.ts); where the test browser has no WebGL the surfaces keep their tint and lit bevel, and
// only the no-blur half is checked.

test.use({ reducedMotion: "reduce" });

/** Every computed filter and backdrop-filter on the page that blurs (the living backdrop's glows excepted, §63 G1). */
const blurs = () =>
  Array.from(document.querySelectorAll<HTMLElement>("body *"))
    .filter((el) => !el.closest(".backdrop"))
    .flatMap((el) =>
      [null, "::before", "::after"].flatMap((pseudo) => {
        const cs = getComputedStyle(el, pseudo);
        const f = [cs.filter, cs.backdropFilter || cs.getPropertyValue("-webkit-backdrop-filter")].join(" ");
        return /blur\(/.test(f) ? [`${el.className}${pseudo ?? ""}: ${f}`] : [];
      }),
    );

for (const path of ["/", "/review", "/stories"])
  test(`${path}: glass bends a copy of the backdrop, and nothing blurs`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    await settle(page);
    expect(await page.evaluate(blurs), "no blur anywhere").toEqual([]);
    // (where WebGL has no GPU behind it, as on the test runners, the lens stays off: lib/lensGL.ts, the page says so)
    // (known once the page is first idle)
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.lens ?? ""), { timeout: 8000 }).not.toBe("");
    const gl = (await page.evaluate(() => document.documentElement.dataset.lens)) === "gpu";
    test.skip(!gl, "this test browser draws WebGL without a GPU: the glass keeps its tint and bevel");
    await expect.poll(() => page.locator(".lg-mirrored > .lg-mirror > canvas").count(), { timeout: 5000 }).toBeGreaterThan(2);
    const wrong = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored")).flatMap((el) => {
        const c = el.querySelector<HTMLCanvasElement>(":scope > .lg-mirror > canvas");
        if (!c) return [`${el.className}: no canvas`];
        const r = c.getBoundingClientRect();
        const out: string[] = [];
        // the canvas covers the surface's padding box (a window-fixed one, the pane its clip, reaches past it: §63
        // G12), under its words, and takes no taps
        const b = el.getBoundingClientRect();
        const x = b.left + el.clientLeft;
        const y = b.top + el.clientTop;
        if (c.classList.contains("lg-mirror__canvas--fixed")) {
          if (r.left > x + 1 || r.top > y + 1 || r.right < x + el.clientWidth - 1 || r.bottom < y + el.clientHeight - 1) out.push(`${el.className}: fixed canvas ${r.left},${r.top} ${r.width}x${r.height} misses ${x},${y} ${el.clientWidth}x${el.clientHeight}`);
        } else if (Math.abs(r.width - el.clientWidth) > 1 || Math.abs(r.height - el.clientHeight) > 1) out.push(`${el.className}: canvas ${r.width}x${r.height} in ${el.clientWidth}x${el.clientHeight}`);
        if (!(Number(getComputedStyle(c.parentElement!).zIndex) < 0) || getComputedStyle(c.parentElement!).pointerEvents !== "none") out.push(`${el.className}: not under its words`);
        if (getComputedStyle(el).isolation !== "isolate") out.push(`${el.className}: not its own stacking context`);
        return out;
      }),
    );
    expect(wrong).toEqual([]);
  });

// §63 G14 (owner, 2026-11-30, the Money pane: "please keep this and implement it for any other place, every single
// other place"): every pane on the backdrop is the same grey glass, one fixed smoke (--glass-smoke over --smoke-rgb)
// whatever is under it, never a mask, a plate, a ramp or a hue, and its words are always the light ink. (These replace
// the adaptive ink's checks, §63 G13: per-pane smoke, dark words over a bright sky, a ramp top to foot.)
const SMOKE_AFTER = `rgba(44, 44, 44, ${GLASS_SMOKE})`;

/** Every mirrored pane's smoke as the browser computes it, and what is wrong with it. */
const smokes = (want: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored")).map((el) => {
    const m = el.querySelector<HTMLElement>(":scope > .lg-mirror")!;
    const after = getComputedStyle(m, "::after");
    const mask = after.maskImage || after.getPropertyValue("-webkit-mask-image");
    const bad: string[] = [];
    const name = el.className.split(" ")[0];
    if (mask && mask !== "none") bad.push(`${name}: a mask (${mask.slice(0, 40)})`);
    if (after.backgroundImage !== "none") bad.push(`${name}: a picture or ramp in the smoke (${after.backgroundImage.slice(0, 40)})`);
    if (after.backgroundColor !== want) bad.push(`${name}: smoke ${after.backgroundColor}, not the one grey ${want}`);
    if (el.dataset.smoke !== undefined || el.dataset.smokeRamp !== undefined || m.style.length) bad.push(`${name}: a smoke written on the pane`);
    return { name, color: after.backgroundColor, bad };
  });

/** Every element that carries an ink or well mark (adaptive ink is gone: none may). */
const inked = () => [
  ...Array.from(document.querySelectorAll<HTMLElement>("[data-ink], [data-well]")).map((el) => `${el.className}: data-ink=${el.dataset.ink ?? ""}`),
  ...(document.documentElement.hasAttribute("data-ws-ink") ? ["html[data-ws-ink]"] : []),
];

/**
 * The lines of words that lie straight on a pane (`within`, every mirrored pane by default), each in its own colour as
 * the page draws it, measured against the lightest pixel under it with the words made clear and every fill, picture and
 * shadow of the pane's own parts hidden: what is left is the pane's smoke over the backdrop. Returns what fails AA and
 * how many lines were measured.
 */
async function wordsKeepAA(page: Page, within = ".lg-mirrored"): Promise<{ bad: string[]; lines: number; dark: string[] }> {
  await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored *"))) if (!el.closest(".lg-mirror")) el.dataset.e2eInk = getComputedStyle(el).color;
  });
  await page.addStyleTag({ content: ".lg-mirrored, .lg-mirrored * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; transition: none !important; }" });
  await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored *")))
      if (!el.closest(".lg-mirror") && !el.classList.contains("lg-mirrored")) {
        const cs = getComputedStyle(el);
        if (el.matches("svg, img, video, canvas, picture") || cs.backgroundImage !== "none" || !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) el.style.setProperty("visibility", "hidden", "important");
      }
  });
  await page.waitForTimeout(200);
  const lines = await page.evaluate((sel) => {
    const out: { pane: string; text: string; ink: string; x: number; y: number; w: number; h: number }[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      if (!el.classList.contains("lg-mirrored")) continue;
      // (words lie in the pane's content box: its padding holds the rim's own light, where a tall line box, a number's
      // roll, may reach but no glyph does)
      const r0 = el.getBoundingClientRect();
      const pc = getComputedStyle(el);
      const box = { left: r0.left + el.clientLeft + parseFloat(pc.paddingLeft), top: r0.top + el.clientTop + parseFloat(pc.paddingTop), right: r0.left + el.clientLeft + el.clientWidth - parseFloat(pc.paddingRight), bottom: r0.top + el.clientTop + el.clientHeight - parseFloat(pc.paddingBottom) };
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const p = n.parentElement;
        if (!n.nodeValue?.trim() || !p || p.closest(".lg-mirror") || p.closest(".lg-mirrored") !== el) continue;
        let cl = box.left;
        let ct = box.top;
        let cr = box.right;
        let cb = box.bottom;
        let own = false;
        for (let a: Element | null = p; a && a !== el; a = a.parentElement) {
          const cs = getComputedStyle(a);
          if (cs.visibility === "hidden" || Number(cs.opacity) < 1) own = true;
          if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
          const r = a.getBoundingClientRect();
          cl = Math.max(cl, r.left + a.clientLeft);
          ct = Math.max(ct, r.top + a.clientTop);
          cr = Math.min(cr, r.left + a.clientLeft + a.clientWidth);
          cb = Math.min(cb, r.top + a.clientTop + a.clientHeight);
        }
        if (own) continue;
        range.selectNodeContents(n);
        for (const q of Array.from(range.getClientRects())) {
          const x0 = Math.max(q.left, cl, 0);
          const x1 = Math.min(q.right, cr, innerWidth);
          const y0 = Math.max(q.top, ct, 0);
          const y1 = Math.min(q.bottom, cb, innerHeight);
          if (x1 - x0 >= 2 && y1 - y0 >= 2) out.push({ pane: el.className.split(" ")[0]!, text: n.nodeValue.trim().slice(0, 24), ink: p.dataset.e2eInk ?? "", x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
        }
      }
    }
    return out;
  }, within);
  const shot = await decode(page, await page.screenshot());
  const k = shot.width / page.viewportSize()!.width;
  const bad: string[] = [];
  const dark: string[] = [];
  for (const l of lines) {
    const ink = (l.ink.match(/[\d.]+/g)?.slice(0, 3).map(Number) as Rgb | undefined) ?? BONE;
    // (the words are always the light ink: a dark word anywhere is the old adaptive ink back)
    if (luminance(ink) < 0.2) dark.push(`${l.pane}: "${l.text}" (${l.ink})`);
    let worst: Rgb = [0, 0, 0];
    for (let y = Math.round((l.y + 1) * k); y < Math.min(shot.height, Math.round((l.y + l.h - 1) * k)); y++)
      for (let x = Math.round((l.x + 1) * k); x < Math.min(shot.width, Math.round((l.x + l.w - 1) * k)); x++) {
        const i = (y * shot.width + x) * 4;
        const px: Rgb = [shot.data[i]!, shot.data[i + 1]!, shot.data[i + 2]!];
        if (luminance(px) > luminance(worst)) worst = px;
      }
    const c = contrast(ink, worst);
    if (c < 4.5) bad.push(`${l.pane}: "${l.text}" (${l.ink}) over ${worst.map(Math.round).join(" ")} = ${c.toFixed(2)}`);
  }
  return { bad, lines: lines.length, dark };
}

const BONE: Rgb = [0xef, 0xe7, 0xda];
const lensOn = async (page: Page) => {
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.lens ?? ""), { timeout: 8000 }).not.toBe("");
  return (await page.evaluate(() => document.documentElement.dataset.lens)) === "gpu";
};
const WHITE_BACKDROP = ".backdrop { background: #fff !important; } .backdrop > *, .backdrop::before, .backdrop::after { display: none !important; content: none !important; background: none !important; }";

test("/library: every pane is the one grey smoke, and over a white picture its cream words keep AA", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/library");
  await settle(page);
  test.skip(!(await lensOn(page)), "this test browser draws WebGL without a GPU: the glass keeps its tint and bevel");
  await expect(page.locator(".setup-todo--rail")).toHaveClass(/lg-mirrored/, { timeout: 5000 });
  await page.mouse.move(0, 0);
  const over = await page.evaluate(smokes, SMOKE_AFTER);
  expect(over.length, "panes bend the copy").toBeGreaterThan(4);
  expect(over.flatMap((s) => s.bad), "one grey smoke on every pane").toEqual([]);
  expect(await page.evaluate(inked), "no adaptive ink").toEqual([]);
  // A white picture: the backdrop made white (its glows, picture and veil gone); the copy is drawn again over it, and
  // every pane keeps the very same smoke (nothing is worked out per backdrop any more).
  await page.addStyleTag({ content: WHITE_BACKDROP });
  await page.evaluate(() => document.querySelector(".backdrop")?.setAttribute("data-e2e-white", ""));
  await page.waitForTimeout(1200);
  const white = await page.evaluate(smokes, SMOKE_AFTER);
  expect(white.flatMap((s) => s.bad), "the same grey smoke over white").toEqual([]);
  expect(await page.evaluate(inked), "no adaptive ink over white").toEqual([]);
  const { bad, lines, dark } = await wordsKeepAA(page);
  expect(lines, "words on the panes").toBeGreaterThan(10);
  expect(dark, "no word goes dark").toEqual([]);
  expect(bad, "every word keeps AA in its own light ink over the smoke over white").toEqual([]);
});

// The setup column's rows scroll on their own on a short screen. WebKit scrolls them on its compositor, ahead of any
// script: the smoke is one fixed colour over the whole pane, so a row that scrolls in lies on the same smoke in the very
// frame it scrolls (read back with no frame in between).
test("/library at 620 px: the setup rows scroll and the pane's smoke stays the same in the same frame", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  await page.setViewportSize({ width: 1440, height: 620 });
  await page.goto("/library");
  await settle(page);
  test.skip(!(await lensOn(page)), "this test browser draws WebGL without a GPU: the glass keeps its tint and bevel");
  await expect(page.locator(".setup-todo--rail")).toHaveClass(/lg-mirrored/, { timeout: 5000 });
  await page.waitForTimeout(600);
  const scrolls = await page.evaluate(() => {
    const s = document.querySelector<HTMLElement>(".setup-todo--rail .setup-todo__scroll");
    return !!s && s.scrollHeight > s.clientHeight + 1;
  });
  expect(scrolls, "the rows scroll at 620 px").toBe(true);
  const result = await page.evaluate(() => {
    const s = document.querySelector<HTMLElement>(".setup-todo--rail .setup-todo__scroll")!;
    const m = document.querySelector<HTMLElement>(".setup-todo--rail > .lg-mirror")!;
    const read = () => {
      const after = getComputedStyle(m, "::after");
      return `${after.backgroundColor} ${after.backgroundImage} ${after.maskImage || after.getPropertyValue("-webkit-mask-image")}`;
    };
    const before = read();
    const out: string[] = [];
    for (const to of [37, 90, s.scrollHeight]) {
      s.scrollTop = to;
      const now = read();
      if (now !== before) out.push(`scrollTop ${s.scrollTop}: ${now} (was ${before})`);
    }
    return { before, out };
  });
  expect(result.before).toBe(`${SMOKE_AFTER} none none`);
  expect(result.out, "the same smoke while the rows scroll").toEqual([]);
});

// Back from the other app every pane is drawn again under the same grey smoke, and no word anywhere carries an ink
// (a pane rebuilt while hidden is the same glass at once).
test("/library: after a trip to Clips Funded and back, every pane is the one grey and no word is inked", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/library");
  await settle(page);
  test.skip(!(await lensOn(page)), "this test browser draws WebGL without a GPU");
  await expect(page.locator(".setup-todo--rail")).toHaveClass(/lg-mirrored/, { timeout: 5000 });
  await page.getByRole("link", { name: "Clips Funded" }).first().click();
  await expect(page).toHaveURL(/\/stories/);
  await page.waitForTimeout(1500);
  // (Clips Funded's own panes: the same grey, the same cream words)
  expect((await page.evaluate(smokes, SMOKE_AFTER)).flatMap((s) => s.bad), "Clips Funded: one grey smoke").toEqual([]);
  expect(await page.evaluate(inked), "Clips Funded: no adaptive ink").toEqual([]);
  await page.getByRole("link", { name: "Clip Factory" }).first().click();
  await expect(page).toHaveURL(/\/library/);
  await page.waitForTimeout(800);
  const back = await page.evaluate(smokes, SMOKE_AFTER);
  expect(back.length, "panes bend the copy again").toBeGreaterThan(4);
  expect(back.flatMap((s) => s.bad), "one grey smoke after the trip").toEqual([]);
  expect(await page.evaluate(inked), "no adaptive ink after the trip").toEqual([]);
  const sidebar = await page.evaluate(() => {
    const a = document.querySelector<HTMLElement>(".sidebar a");
    const v = a ? (getComputedStyle(a).color.match(/[\d.]+/g) ?? []).map(Number) : [];
    return [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0] as [number, number, number];
  });
  expect(luminance(sidebar), "the sidebar's words stay cream").toBeGreaterThan(0.5);
});

// Over a picture with a bright sky above and a dark road below (the owner's sunset car), the hero's words stay cream
// over the sky as over the road, on the same grey glass, and keep AA there with their shadows stripped.
test("/: over a bright sky the hero's words stay cream and keep AA on the one grey glass", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await settle(page);
  test.skip(!(await lensOn(page)), "this test browser draws WebGL without a GPU");
  await page.addStyleTag({ content: ".backdrop { background: linear-gradient(180deg, #e9b679 0, #f0c48c 560px, #141414 560px) !important; } .backdrop > *, .backdrop::before, .backdrop::after { display: none !important; content: none !important; background: none !important; }" });
  await page.evaluate(() => document.querySelector(".backdrop")?.setAttribute("data-e2e-split", ""));
  await expect(page.locator(".hero.lg-mirrored")).toHaveCount(1, { timeout: 5000 });
  await page.waitForTimeout(1200);
  expect((await page.evaluate(smokes, SMOKE_AFTER)).flatMap((s) => s.bad), "one grey smoke over the sky").toEqual([]);
  expect(await page.evaluate(inked)).toEqual([]);
  const { bad, lines, dark } = await wordsKeepAA(page, ".hero");
  expect(lines, "the hero's words").toBeGreaterThan(0);
  expect(dark, "no word goes dark").toEqual([]);
  expect(bad, "the hero's cream words keep AA over the sky").toEqual([]);
});

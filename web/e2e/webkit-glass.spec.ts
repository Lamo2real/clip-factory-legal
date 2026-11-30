import { expect, test } from "@playwright/test";
import { settle } from "./helpers.ts";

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
    const gl = (await page.evaluate(() => document.documentElement.dataset.lens)) === "gpu";
    test.skip(!gl, "this test browser draws WebGL without a GPU: the glass keeps its tint and bevel");
    await expect.poll(() => page.locator(".lg-mirrored > .lg-mirror > canvas").count(), { timeout: 5000 }).toBeGreaterThan(2);
    const wrong = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored")).flatMap((el) => {
        const c = el.querySelector<HTMLCanvasElement>(":scope > .lg-mirror > canvas");
        if (!c) return [`${el.className}: no canvas`];
        const r = c.getBoundingClientRect();
        const out: string[] = [];
        // the canvas covers the surface's padding box, under its words, and takes no taps
        if (Math.abs(r.width - el.clientWidth) > 1 || Math.abs(r.height - el.clientHeight) > 1) out.push(`${el.className}: canvas ${r.width}x${r.height} in ${el.clientWidth}x${el.clientHeight}`);
        if (!(Number(getComputedStyle(c.parentElement!).zIndex) < 0) || getComputedStyle(c.parentElement!).pointerEvents !== "none") out.push(`${el.className}: not under its words`);
        if (getComputedStyle(el).isolation !== "isolate") out.push(`${el.className}: not its own stacking context`);
        return out;
      }),
    );
    expect(wrong).toEqual([]);
  });

// §63 G4 (owner, 2026-11-30): a pane's tint lies as tight plates under its words, never a wash, and the setup list's
// column beside the page is clear glass too. contrast.spec's scan cannot see the scrim (it assumes full tint under every
// word), so here each pane's scrim is read back and every line of words that shows (what a box cuts off is not read)
// must lie on full tint.
declare global {
  interface Window {
    __scrimCheck(only?: string): Promise<{ bad: string[]; panes: number; clear: number }>;
  }
}
const scrimCheck = () => {
  window.__scrimCheck = async (only?: string) => {
    const bad: string[] = [];
    let panes = 0;
    let clear = 0;
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored"))) {
      if (only && !el.matches(only)) continue;
      const v = el.querySelector<HTMLElement>(":scope > .lg-mirror")?.style.getPropertyValue("--lg-scrim") ?? "";
      if (!v) continue;
      panes++;
      const img = new Image();
      img.src = v.slice(5, -2);
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const x = c.getContext("2d")!;
      x.drawImage(img, 0, 0);
      const data = x.getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      for (let i = 3; i < data.length; i += 4) sum += data[i]! / 255;
      if (sum / (data.length / 4) < 0.85) clear++;
      const sx = img.width / el.clientWidth;
      const sy = img.height / el.clientHeight;
      const box = el.getBoundingClientRect();
      const ox = box.left + el.clientLeft;
      const oy = box.top + el.clientTop;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const p = n.parentElement;
        if (!n.nodeValue?.trim() || !p || p.closest(".lg-mirror") || p.closest(".lg-mirrored") !== el) continue;
        // (the part of the words that shows: cut to the pane and to every box between them that cuts off its overflow)
        let cl = box.left;
        let ct = box.top;
        let cr = box.right;
        let cb = box.bottom;
        for (let a: Element | null = p; a && a !== el; a = a.parentElement) {
          const cs = getComputedStyle(a);
          if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
          const r = a.getBoundingClientRect();
          cl = Math.max(cl, r.left + a.clientLeft);
          ct = Math.max(ct, r.top + a.clientTop);
          cr = Math.min(cr, r.left + a.clientLeft + a.clientWidth);
          cb = Math.min(cb, r.top + a.clientTop + a.clientHeight);
        }
        range.selectNodeContents(n);
        for (const q of Array.from(range.getClientRects())) {
          const x0 = Math.max(q.left, cl) - ox;
          const x1 = Math.min(q.right, cr) - ox;
          const y0 = Math.max(q.top, ct) - oy;
          const y1 = Math.min(q.bottom, cb) - oy;
          if (x1 <= x0 || y1 <= y0) continue;
          for (let yy = y0; yy <= y1; yy += 2)
            for (let xx = x0; xx <= x1; xx += 2) {
              const a = data[(Math.min(img.height - 1, Math.floor(yy * sy)) * img.width + Math.min(img.width - 1, Math.floor(xx * sx))) * 4 + 3]!;
              if (a < 250) {
                bad.push(`${el.className.split(" ")[0]}: "${n.nodeValue.trim().slice(0, 24)}" at ${Math.round(xx)},${Math.round(yy)} alpha ${a}`);
                xx = x1 + 1;
                yy = y1 + 1;
              }
            }
        }
      }
    }
    return { bad, panes, clear };
  };
};

test("/library: the setup column is clear glass, and every word lies on full tint", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  await page.addInitScript(scrimCheck);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/library");
  await settle(page);
  // (whether the lens runs is known once the page is first idle)
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.lens ?? ""), { timeout: 8000 }).not.toBe("");
  const gl = (await page.evaluate(() => document.documentElement.dataset.lens)) === "gpu";
  test.skip(!gl, "this test browser draws WebGL without a GPU: the glass keeps its tint and bevel");
  await expect(page.locator(".setup-todo--rail")).toHaveClass(/lg-mirrored/, { timeout: 5000 });
  // (the scrims are laid at most every 150 ms: let the last one land)
  await page.waitForTimeout(600);
  const result = await page.evaluate(() => window.__scrimCheck());
  expect(result.bad, "every word on full tint").toEqual([]);
  expect(result.panes).toBeGreaterThan(4);
  // (tight plates: most panes are mostly clear glass)
  expect(result.clear).toBeGreaterThan(result.panes / 2);
});

// The setup column's rows scroll on their own on a short screen. WebKit scrolls them on its compositor, ahead of any
// script, so the scrim that is there already must hold every row that shows, in the very frame it scrolls: read back
// with no frame in between.
test("/library at 620 px: the setup rows scroll and every word stays on full tint in the same frame", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  await page.addInitScript(scrimCheck);
  await page.setViewportSize({ width: 1440, height: 620 });
  await page.goto("/library");
  await settle(page);
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.lens ?? ""), { timeout: 8000 }).not.toBe("");
  const gl = (await page.evaluate(() => document.documentElement.dataset.lens)) === "gpu";
  test.skip(!gl, "this test browser draws WebGL without a GPU: the glass keeps its tint and bevel");
  await expect(page.locator(".setup-todo--rail")).toHaveClass(/lg-mirrored/, { timeout: 5000 });
  await page.waitForTimeout(600);
  const scrolls = await page.evaluate(() => {
    const s = document.querySelector<HTMLElement>(".setup-todo--rail .setup-todo__scroll");
    return !!s && s.scrollHeight > s.clientHeight + 1;
  });
  expect(scrolls, "the rows scroll at 620 px").toBe(true);
  const result = await page.evaluate(async () => {
    const s = document.querySelector<HTMLElement>(".setup-todo--rail .setup-todo__scroll")!;
    const out: string[] = [];
    for (const to of [37, 90, s.scrollHeight]) {
      s.scrollTop = to;
      // (no frame in between: the scrim as it was before the scroll)
      const r = await window.__scrimCheck(".setup-todo--rail");
      if (!r.panes) out.push(`no scrim at ${to}`);
      out.push(...r.bad.map((b) => `scrollTop ${s.scrollTop}: ${b}`));
    }
    return out;
  });
  expect(result, "every word on full tint while the rows scroll").toEqual([]);
});

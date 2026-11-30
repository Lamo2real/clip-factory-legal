import { expect, test } from "@playwright/test";
import { contrast, luminance, type Rgb } from "../src/lib/background.ts";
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

// §63 (owner, 2026-11-30: "remove the green part ... so boxy around the text"): a pane on the backdrop is smoked clear
// glass, one even neutral smoke over the whole pane (lib/glassSmoke.ts), never a mask, a plate or a shape round its
// words, and never a hue. Its strength is worked out from the backdrop under the pane: over a white picture it is just
// strong enough that bone keeps AA under every word. (This replaces the scrim's checks, "every word lies on full tint":
// the same promise, measured for the new design: the words' worst pixel with the words made clear.)
const BONE: Rgb = [0xef, 0xe7, 0xda];

/** Every mirrored pane's smoke as the browser computes it, and what is wrong with it. */
const smokes = () =>
  Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored")).map((el) => {
    const m = el.querySelector<HTMLElement>(":scope > .lg-mirror")!;
    const after = getComputedStyle(m, "::after");
    const mask = after.maskImage || after.getPropertyValue("-webkit-mask-image");
    const c = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(after.backgroundColor);
    const a = c ? Number(c[4] ?? 1) : 0;
    const bad: string[] = [];
    const name = el.className.split(" ")[0];
    if (mask && mask !== "none") bad.push(`${name}: a mask (${mask.slice(0, 40)})`);
    // (over the even part, only the neutral ramp top to foot, §63 G13: grey stops, nothing else)
    const ramp = after.backgroundImage;
    const stops = ramp === "none" ? [] : (ramp.match(/rgba?\([^)]*\)/g) ?? []);
    if (ramp !== "none" && (!/^linear-gradient\(/.test(ramp) || /url\(/.test(ramp) || stops.some((c) => { const v = c.match(/[\d.]+/g)!; return v[0] !== v[1] || v[1] !== v[2]; })))
      bad.push(`${name}: a picture in the smoke (${ramp.slice(0, 40)})`);
    if (!c || c[1] !== c[2] || c[2] !== c[3]) bad.push(`${name}: not neutral (${after.backgroundColor})`);
    if (a < 0.12 - 1e-6) bad.push(`${name}: smoke ${a} under its floor`);
    if (!el.dataset.smoke) bad.push(`${name}: no smoke worked out`);
    return { name, color: after.backgroundColor, smoke: m.style.getPropertyValue("--lg-smoke"), bad };
  });

test("/library: every pane is one even neutral smoke, and over a white picture bone keeps AA under every word", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/library");
  await settle(page);
  // (whether the lens runs is known once the page is first idle)
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.lens ?? ""), { timeout: 8000 }).not.toBe("");
  const gl = (await page.evaluate(() => document.documentElement.dataset.lens)) === "gpu";
  test.skip(!gl, "this test browser draws WebGL without a GPU: the glass keeps its tint and bevel");
  await expect(page.locator(".setup-todo--rail")).toHaveClass(/lg-mirrored/, { timeout: 5000 });
  await page.mouse.move(0, 0);
  const over = await page.evaluate(smokes);
  expect(over.length, "panes bend the copy").toBeGreaterThan(4);
  expect(over.flatMap((s) => s.bad), "one even neutral smoke").toEqual([]);
  // A white picture: the backdrop made white (its glows, picture and veil gone); the copy is drawn again and every
  // pane's smoke worked out again over it.
  await page.addStyleTag({ content: ".backdrop { background: #fff !important; } .backdrop > *, .backdrop::before, .backdrop::after { display: none !important; content: none !important; background: none !important; }" });
  await page.evaluate(() => document.querySelector(".backdrop")?.setAttribute("data-e2e-white", ""));
  await expect.poll(async () => (await page.evaluate(smokes)).map((s) => s.smoke).join(" "), { timeout: 5000, intervals: [300] }).not.toBe(over.map((s) => s.smoke).join(" "));
  // (a darker smoke is laid at once; a lighter one eases in)
  await page.waitForTimeout(800);
  // Adaptive ink (§63 G13, owner: "I just said glassy"): over a white picture dark ink reaches AA on a light smoke, so a
  // pane whose words all went dark stays light glass (0.35 at most), never a dark-grey card. (A lighter smoke is laid
  // once the pane has been still a moment: SMOKE_EVERY.)
  const glassy = () =>
    Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored")).map((el) => {
      const inks = Array.from(el.querySelectorAll<HTMLElement>("[data-ink]"))
        .filter((b) => b.closest(".lg-mirrored") === el)
        .map((b) => b.dataset.ink);
      if (el.dataset.ink) inks.push(el.dataset.ink);
      return { name: el.className.split(" ")[0]!, dark: inks.length > 0 && inks.every((i) => i === "dark"), smoke: Number(el.dataset.smoke) };
    });
  await expect
    .poll(async () => (await page.evaluate(glassy)).filter((p) => p.dark && p.smoke > 0.35).map((p) => `${p.name}: ${p.smoke}`), { timeout: 10000, intervals: [500] })
    .toEqual([]);
  const light = (await page.evaluate(glassy)).filter((p) => p.dark);
  expect(light.length, "panes over a white picture whose words all went dark").toBeGreaterThan(2);
  const white = await page.evaluate(smokes);
  expect(white.flatMap((s) => s.bad), "one even neutral smoke over white").toEqual([]);
  // Each word's real ink (adaptive ink, §63 G13: dark over a bright backdrop, bone over a dark one), read before the
  // words are made clear.
  await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored *"))) if (!el.closest(".lg-mirror")) el.dataset.e2eInk = getComputedStyle(el).color;
  });
  // The words made clear, no shadow: what is left under them is the smoke itself over the white picture.
  await page.addStyleTag({ content: ".lg-mirrored, .lg-mirrored * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; transition: none !important; }" });
  // (and everything in a pane that paints a fill of its own, a picture or a graphic is hidden: a row, a button, a
  // sliding highlight, a meaning dot; what is left is the pane's smoke alone)
  await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored *")))
      if (!el.closest(".lg-mirror") && !el.classList.contains("lg-mirrored")) {
        const cs = getComputedStyle(el);
        if (el.matches("svg, img, video, canvas, picture") || cs.backgroundImage !== "none" || !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) el.style.setProperty("visibility", "hidden", "important");
      }
  });
  await page.waitForTimeout(200);
  // The lines of words that lie straight on a pane's smoke (no fill of their own between them and the pane), in the
  // part that shows.
  const lines = await page.evaluate(() => {
    const out: { pane: string; text: string; ink: string; x: number; y: number; w: number; h: number }[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored"))) {
      const box = el.getBoundingClientRect();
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
  });
  expect(lines.length, "words on the panes").toBeGreaterThan(10);
  const shot = await decode(page, await page.screenshot());
  const k = shot.width / 1440;
  const bad: string[] = [];
  let dark = 0;
  for (const l of lines) {
    // (its own ink: bone, or its dark twin, measured against the worst pixel for it, the lightest or the darkest)
    const ink = (l.ink.match(/[\d.]+/g)?.slice(0, 3).map(Number) as Rgb | undefined) ?? BONE;
    const isDark = luminance(ink) < 0.2;
    if (isDark) dark++;
    let worst: Rgb = isDark ? [255, 255, 255] : [0, 0, 0];
    for (let y = Math.round((l.y + 1) * k); y < Math.min(shot.height, Math.round((l.y + l.h - 1) * k)); y++)
      for (let x = Math.round((l.x + 1) * k); x < Math.min(shot.width, Math.round((l.x + l.w - 1) * k)); x++) {
        const i = (y * shot.width + x) * 4;
        const px: Rgb = [shot.data[i]!, shot.data[i + 1]!, shot.data[i + 2]!];
        if (isDark ? luminance(px) < luminance(worst) : luminance(px) > luminance(worst)) worst = px;
      }
    const c = contrast(ink, worst);
    if (c < 4.5) bad.push(`${l.pane}: "${l.text}" (${l.ink}) over ${worst.map(Math.round).join(" ")} = ${c.toFixed(2)}`);
  }
  test.info().annotations.push({ type: "ink over white", description: `${dark} of ${lines.length} lines dark; smoke ${white.map((s) => s.smoke).join(" ")}` });
  expect(bad, "every word keeps AA in its own ink over the smoke over white").toEqual([]);
  // Over a white picture the words go dark and the glass stays light (owner: "glassy", not dark-grey cards).
  expect(dark, "words over a white picture take dark ink").toBeGreaterThan(lines.length / 2);
});

// The setup column's rows scroll on their own on a short screen. WebKit scrolls them on its compositor, ahead of any
// script: the smoke is one even colour over the whole pane, so a row that scrolls in lies on the same smoke in the very
// frame it scrolls (read back with no frame in between). (Was: "every word stays on full tint", the scrim's plates.)
test("/library at 620 px: the setup rows scroll and the pane's smoke stays the same in the same frame", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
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
  const result = await page.evaluate(() => {
    const s = document.querySelector<HTMLElement>(".setup-todo--rail .setup-todo__scroll")!;
    const m = document.querySelector<HTMLElement>(".setup-todo--rail > .lg-mirror")!;
    const read = () => {
      const after = getComputedStyle(m, "::after");
      return `${after.backgroundColor} ${after.maskImage || after.getPropertyValue("-webkit-mask-image")} ${m.style.getPropertyValue("--lg-smoke")}`;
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
  expect(result.before).toMatch(/none/);
  expect(result.out, "the same even smoke while the rows scroll").toEqual([]);
});

// Adaptive ink (§63 G13): back from the other app every pane's blocks of words still carry their ink, at once (a pane
// rebuilt while hidden is inked again, never left cream on light glass until it moves).
test("/library: after a trip to Clips Funded and back, every block of words still has its ink", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/library");
  await settle(page);
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.lens ?? ""), { timeout: 8000 }).not.toBe("");
  test.skip((await page.evaluate(() => document.documentElement.dataset.lens)) !== "gpu", "this test browser draws WebGL without a GPU");
  await expect(page.locator(".setup-todo--rail")).toHaveClass(/lg-mirrored/, { timeout: 5000 });
  const bare = () =>
    Array.from(document.querySelectorAll<HTMLElement>(".lg-mirrored"))
      .filter((el) => el.checkVisibility())
      .filter((el) => !el.querySelector("[data-ink]") && !el.dataset.ink)
      .map((el) => el.className.split(" ")[0]);
  await expect.poll(() => page.evaluate(bare), { timeout: 8000 }).toEqual([]);
  await page.getByRole("link", { name: "Clips Funded" }).first().click();
  await expect(page).toHaveURL(/\/stories/);
  await page.waitForTimeout(1500);
  await page.getByRole("link", { name: "Clip Factory" }).first().click();
  await expect(page).toHaveURL(/\/library/);
  await expect.poll(() => page.evaluate(bare), { timeout: 3000 }).toEqual([]);
});

// Over a picture with a bright sky above and a dark road below, the words over the sky go dark on light glass and the
// smoke stays light there (the owner's "glassy"), while those over the road keep cream: the ramp top to foot.
test("/: over a bright sky the hero's words go dark and its top stays light glass", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await settle(page);
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.lens ?? ""), { timeout: 8000 }).not.toBe("");
  test.skip((await page.evaluate(() => document.documentElement.dataset.lens)) !== "gpu", "this test browser draws WebGL without a GPU");
  await page.addStyleTag({ content: ".backdrop { background: linear-gradient(180deg, #e9b679 0, #f0c48c 560px, #141414 560px) !important; } .backdrop > *, .backdrop::before, .backdrop::after { display: none !important; content: none !important; background: none !important; }" });
  await page.evaluate(() => document.querySelector(".backdrop")?.setAttribute("data-e2e-split", ""));
  const top = () => {
    const el = document.querySelector<HTMLElement>(".hero.lg-mirrored");
    const h = el?.querySelector<HTMLElement>(".hero__title");
    return { ink: h?.dataset.ink ?? h?.closest<HTMLElement>("[data-ink]")?.dataset.ink ?? "", top: Number((el?.dataset.smokeRamp ?? "1").split(" ")[0]) };
  };
  await expect.poll(() => page.evaluate(top), { timeout: 10000, intervals: [500] }).toEqual({ ink: "dark", top: 0.12 });
});

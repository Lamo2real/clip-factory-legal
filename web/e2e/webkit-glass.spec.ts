import { expect, test } from "@playwright/test";
import { settle } from "./helpers.ts";

// Real liquid glass in WebKit (CONTRACTS §62, ADR-120): Safari, the iPhone and the Mac app bend a copy of the page's own
// backdrop on the GPU, inside each glass surface (lib/mirrorGlass.ts), and nothing in either app's UI blurs. Run in
// WebKit (playwright.config.ts); where the test browser has no WebGL the surfaces keep their tint and lit bevel, and
// only the no-blur half is checked.

test.use({ reducedMotion: "reduce" });

/** Every computed filter and backdrop-filter on the page that blurs (the living backdrop's glows excepted, §62 G1). */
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
    // (WebGL drawn by the CPU, as on the test runners, keeps the lens off: lib/lensGL.ts software())
    const gl = await page.evaluate(() => {
      const g = document.createElement("canvas").getContext("webgl");
      if (!g) return false;
      const info = g.getExtension("WEBGL_debug_renderer_info");
      return !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(g.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : g.RENDERER)));
    });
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

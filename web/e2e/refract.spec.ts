import { expect, test } from "@playwright/test";
import { settle, waitLensReady } from "./helpers.ts";
import { busyness, decode } from "./pixels.ts";

// Real liquid glass (CONTRACTS §60 and §61, ADR-117 and ADR-118): in Chromium every surface that draws its own
// backdrop-filter bends what is behind it with a lens of its own size (lib/liquidGlass.ts, app/useLiquidGlass.ts), with
// no blur at all: the words a bar's tint holds at AA lie bent under it, never frosted. And the budget holds (Windows
// WebView2, ADR-87): at most twenty-four surfaces bend on a screen, the bars first, never a title plate.

test.use({ reducedMotion: "reduce" });

test("text under the phone tab bar is held back by its darker tint, never blurred", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await settle(page);
  await waitLensReady(page);
  expect(await page.evaluate(() => document.documentElement.classList.contains("refract"))).toBe(true);
  const bar = page.locator("nav.tabbar");
  await expect(bar, "the tab bar bends").toHaveClass(/\blg-on\b/);
  // Its own tail: planned for white, it dims nothing (--glass-brightness 1 on the bar, never :root's).
  expect(await bar.evaluate((el) => getComputedStyle(el).backdropFilter)).toMatch(/^url\("?#lg-\d+"?\) saturate\([\d.]+\) brightness\(1\)$/);
  // The lens has no blur in it (§61): it bends and splits the colours at the rim, and lights it.
  expect(await bar.evaluate((el) => document.querySelector(/url\("?(#lg-\d+)"?\)/.exec(getComputedStyle(el).backdropFilter)![1]!)!.innerHTML)).not.toMatch(/feGaussianBlur/);
  const box = (await bar.boundingBox())!;
  // Sharp white words right under the bar, and the bar's own icons hidden so only what is behind it is measured.
  await page.evaluate((y) => {
    const d = document.createElement("div");
    d.textContent = "Paste a link Pick a video YouTube Twitch or Kick link ".repeat(8);
    Object.assign(d.style, { position: "fixed", left: "0", right: "0", top: `${y}px`, zIndex: "1", color: "#fff", font: "700 18px sans-serif", lineHeight: "20px" });
    document.body.append(d);
    for (const c of Array.from(document.querySelectorAll("nav.tabbar > *"))) (c as HTMLElement).style.visibility = "hidden";
  }, box.y);
  await page.waitForTimeout(300);
  const clip = { x: box.x + 16, y: box.y + 8, width: box.width - 32, height: box.height - 16 };
  const through = busyness(await decode(page, await page.screenshot({ clip })));
  // Bare: the words with nothing of the bar over them (its lens and its tint both off; at the one grey, §63 G14, its tint
  // alone already holds them back, so a bare read with the tint left on had too little to see).
  await page.addStyleTag({ content: "nav.tabbar { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; background: none !important; }" });
  await page.waitForTimeout(300);
  const bare = busyness(await decode(page, await page.screenshot({ clip })));
  expect(bare, "the words behind are there to see").toBeGreaterThan(4);
  // Held back by the bar's own darker tint (the owner, 2026-11-29: "Yes, darker bars", CONTRACTS §63 G9), never by a
  // blur (the lens above has none): the words behind barely read through.
  expect(through, `through the bar ${through.toFixed(2)} vs bare ${bare.toFixed(2)}`).toBeLessThan(bare * 0.6);
});

/** Every screen of the app, Money included. */
const SCREENS = ["/", "/jobs", "/review", "/library", "/money", "/settings", "/campaigns", "/campaigns/find"];

for (const size of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
])
  test(`every glass surface bends with a lens of its own size, within the budget, at ${size.width}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    for (const path of SCREENS) {
      await page.goto(path);
      await settle(page);
      // The lenses are drawn two a frame, each once its map is decoded: the page marks when every one is drawn
      // (lib/lensReady.ts), so the checks below never read a page whose lenses have not started yet.
      await waitLensReady(page);
      expect(await page.evaluate(() => document.documentElement.classList.contains("refract")), path).toBe(true);
      // Every bending surface's filter is its own size.
      await expect
        .poll(
          () =>
            page.evaluate(() =>
              Array.from(document.querySelectorAll<HTMLElement>(".lg-on")).every((el) => {
                // (a pane on the backdrop bends a copy of it on the GPU, §63: its canvas covers it)
                if (el.classList.contains("lg-mirrored")) {
                  const c = el.querySelector<HTMLCanvasElement>(":scope > .lg-mirror > canvas")?.getBoundingClientRect();
                  return !!c && Math.abs(c.width - el.clientWidth) <= 1 && Math.abs(c.height - el.clientHeight) <= 1;
                }
                const id = /url\("?#([^")]+)"?\)/.exec(getComputedStyle(el).backdropFilter)?.[1];
                const f = id ? document.getElementById(id) : null;
                return !!f && Number(f.getAttribute("width")) === el.offsetWidth && Number(f.getAttribute("height")) === el.offsetHeight;
              }),
            ),
          { timeout: 10_000, message: `${path}: every lens is drawn at its surface's size` },
        )
        .toBe(true);
      const seen = await page.evaluate(() => {
        const bending = Array.from(document.querySelectorAll<HTMLElement>("body *")).filter((el) => /url\(/.test(getComputedStyle(el).backdropFilter));
        return {
          bending: bending.map((el) => {
            const id = /url\("?#([^")]+)"?\)/.exec(getComputedStyle(el).backdropFilter)![1]!;
            const f = document.getElementById(id);
            return {
              name: `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`,
              on: el.classList.contains("lg-on"),
              // its layout box (a launcher scaling in and out has a smaller box on screen; the lens is in its own space)
              size: [el.offsetWidth, el.offsetHeight],
              filter: f ? [Number(f.getAttribute("width")), Number(f.getAttribute("height"))] : null,
              map: !!f?.querySelector("feImage[href^='data:image/png']") && !!f?.querySelector("feDisplacementMap"),
            };
          }),
          turbulence: document.querySelectorAll("feTurbulence").length,
          mirrored: document.querySelectorAll(".lg-mirrored").length,
          bar: Array.from(document.querySelectorAll<HTMLElement>(".sidebar, .tabbar")).filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden").map((el) => el.classList.contains("lg-on")),
          plates: Array.from(document.querySelectorAll<HTMLElement>(".page-head__text, .dash-head__text")).map((el) => getComputedStyle(el).backdropFilter),
        };
      });
      const names = seen.bending.map((b) => b.name).join(", ");
      expect(seen.bending.length + seen.mirrored, `${path} at ${size.width}: something bends`).toBeGreaterThan(0);
      expect(seen.mirrored, `${path} at ${size.width}: panes on the backdrop`).toBeLessThanOrEqual(24);
      expect(seen.bending.length, `${path} at ${size.width}: ${names}`).toBeLessThanOrEqual(24);
      for (const b of seen.bending) {
        expect(b.on, `${path}: ${b.name}`).toBe(true);
        // Its own size, so the rim follows its own corners (a stretched map would make them uneven).
        expect(b.filter, `${path}: ${b.name}`).toEqual(b.size);
        expect(b.map, `${path}: ${b.name} uses a still lens map`).toBe(true);
      }
      expect(seen.turbulence, path).toBe(0);
      // The bars come first: the sidebar or the tab bar always bends.
      expect(seen.bar.length, path).toBeGreaterThan(0);
      expect(seen.bar.every(Boolean), path).toBe(true);
      // The page title plates hold their words by their tint: no blur and no bend of their own.
      for (const filter of seen.plates) expect(filter, path).toBe("none");
    }
  });

test("nothing bends when the device asks for more contrast", async ({ page }) => {
  await page.emulateMedia({ contrast: "more" });
  await page.goto("/");
  await settle(page);
  // (nothing bends: the page is marked ready as soon as that is known)
  await waitLensReady(page);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>("body *")).filter((el) => /url\(/.test(getComputedStyle(el).backdropFilter)).length)).toBe(0);
  expect(await page.locator(".lg-on").count()).toBe(0);
});

import { expect, test } from "@playwright/test";
import { settle, waitLensReady } from "./helpers.ts";
import { busyness, decode } from "./pixels.ts";

// The light look (CONTRACTS §114): the lens is off. No surface bends the page (no `url(#lg-..)` backdrop filter, no
// html.refract, no .lg-on); the one blur kept is the phone tab bar's, with a firm white veil so the words that scroll
// under it are held back, never read through. The page is still marked lens-ready at once (nothing to wait for).

test.use({ reducedMotion: "reduce" });

test("text under the phone tab bar is held back by its white veil, with no lens", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await settle(page);
  await waitLensReady(page);
  expect(await page.evaluate(() => document.documentElement.classList.contains("refract"))).toBe(false);
  const bar = page.locator("nav.tabbar");
  await expect(bar, "the tab bar does not bend").not.toHaveClass(/\blg-on\b/);
  const filter = await bar.evaluate((el) => getComputedStyle(el).backdropFilter);
  expect(filter, "a plain blur, no lens").toMatch(/blur\(/);
  expect(filter).not.toMatch(/url\(/);
  const box = (await bar.boundingBox())!;
  // Sharp dark words right under the bar, and the bar's own icons hidden so only what is behind it is measured.
  await page.evaluate((y) => {
    const d = document.createElement("div");
    d.textContent = "Paste a link Pick a video YouTube Twitch or Kick link ".repeat(8);
    Object.assign(d.style, { position: "fixed", left: "0", right: "0", top: `${y}px`, zIndex: "1", color: "#000", font: "700 18px sans-serif", lineHeight: "20px" });
    document.body.append(d);
    for (const c of Array.from(document.querySelectorAll("nav.tabbar > *"))) (c as HTMLElement).style.visibility = "hidden";
  }, box.y);
  await page.waitForTimeout(300);
  const clip = { x: box.x + 16, y: box.y + 8, width: box.width - 32, height: box.height - 16 };
  const through = busyness(await decode(page, await page.screenshot({ clip })));
  // Bare: the words with nothing of the bar over them.
  await page.addStyleTag({ content: "nav.tabbar { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; background: none !important; }" });
  await page.waitForTimeout(300);
  const bare = busyness(await decode(page, await page.screenshot({ clip })));
  expect(bare, "the words behind are there to see").toBeGreaterThan(4);
  expect(through, `through the bar ${through.toFixed(2)} vs bare ${bare.toFixed(2)}`).toBeLessThan(bare * 0.6);
});

/** Every screen of the app, Money included. */
const SCREENS = ["/", "/jobs", "/review", "/library", "/money", "/settings", "/campaigns", "/campaigns/find"];

for (const size of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
])
  test(`no surface bends the page in the light look, at ${size.width}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    for (const path of SCREENS) {
      await page.goto(path);
      await settle(page);
      await waitLensReady(page);
      expect(await page.evaluate(() => document.documentElement.classList.contains("refract")), path).toBe(false);
      const bent = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>("body *")).filter((el) => /url\(/.test(getComputedStyle(el).backdropFilter)).length);
      expect(bent, `${path}: nothing uses a lens`).toBe(0);
      expect(await page.locator(".lg-on").count(), path).toBe(0);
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

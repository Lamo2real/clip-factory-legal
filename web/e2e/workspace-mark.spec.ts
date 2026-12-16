import { expect, test, type Page } from "@playwright/test";
import { settle } from "./helpers.ts";

// Both apps' marks are the real logo wherever the shell draws them: the cut frame (CONTRACTS §102, ClipMark.tsx), the
// 9:16 frame cut open into a C with its corner lifted out as the record light, and Clips Funded's logo is that very mark
// in its own colours (the owner, 22-23 Nov: "the same logo as clip factory but with the colors in clip factory stories";
// components/WorkspaceMark.tsx, styles/ws-mark.css). The Clips Funded mark is in Clips Funded's own warm colours
// everywhere it stands for Clips Funded: on Clip Factory's round toggle that goes to Clips Funded (a phone's top bar, and
// the computer's dock beside a folded sidebar), on the start-up card while Clips Funded's code loads, and in Clips
// Funded's own rail and top bar. Inside Clips Funded the toggle back to Clip Factory shows Clip Factory's real mark: its
// green frame on its bone tile with the vermilion light, computed exactly as Clip Factory's own .brand__mark.

test.use({ reducedMotion: "reduce" });

/** Clips Funded's warm logo (glass-tokens.css §13): the flat cream tile, the espresso frame, the orange light. */
const WARM = { tile: "rgb(255, 243, 228)", letter: "rgb(42, 22, 11)", dot: "rgb(255, 138, 61)" };
/** Clip Factory's own mark (layout.css .brand__mark; tokens.css). */
const CLIPS = { tile: "rgba(239, 231, 218, 0.92)", letter: "rgb(15, 55, 43)", dot: "rgb(232, 57, 43)" };
/** The cut frame's drawing (ClipMark.tsx MARK_FRAME). */
const FRAME = "M386 224H578V320H482V704H710V800H386Z";

type Mark = { tag: string; cls: string; text: string; tile: string; tileImage: string; frame: string | null; dot: string | null; d: string | null; svg: number } | null;

/** A mark as drawn: its tile (colour and picture), its frame (colour and shape), its light. */
async function markOf(page: Page, selector: string): Promise<Mark> {
  return page.evaluate((sel) => {
    const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.checkVisibility());
    if (!el) return null;
    const cs = getComputedStyle(el);
    const frame = el.querySelector<SVGPathElement>(".mark-glyph__frame");
    const dot = el.querySelector<SVGPathElement>(".mark-glyph__light");
    return {
      tag: el.tagName,
      cls: el.className,
      text: (el.textContent ?? "").trim(),
      tile: cs.backgroundColor,
      tileImage: cs.backgroundImage,
      frame: frame ? getComputedStyle(frame).fill : null,
      dot: dot ? getComputedStyle(dot).fill : null,
      d: frame?.getAttribute("d") ?? null,
      svg: el.querySelectorAll("svg").length,
    };
  }, selector);
}

function expectWarm(m: Mark, why: string) {
  expect(m, why).not.toBeNull();
  expect(m!.cls, why).toContain("ws-mark");
  expect(m!.text, `${why}: a drawing, no letter`).toBe("");
  expect(m!.svg, why).toBe(1);
  expect(m!.d, `${why}: the cut frame`).toBe(FRAME);
  expect(m!.tile, `${why}: the cream tile`).toBe(WARM.tile);
  expect(m!.tileImage, `${why}: one flat colour`).toBe("none");
  expect(m!.frame, `${why}: the espresso frame`).toBe(WARM.letter);
  expect(m!.dot, `${why}: the orange light`).toBe(WARM.dot);
}

async function on(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("cf.storiesPreview", "1");
    localStorage.setItem("cf.stories.prefs", JSON.stringify({ setupShown: ["stories"] }));
  });
}

async function storiesReady(page: Page) {
  await page.locator(".stories-app[data-ws]").waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => !document.querySelector(".st-loading, .boot"), undefined, { timeout: 25_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

/** Clip Factory's own brand mark: the cut frame on its tile, untouched by either toggle. */
async function clipsBrand(page: Page) {
  const brand = await markOf(page, "[data-app-pane]:not([hidden]) .brand__mark:not(.ws-mark), .app .brand__mark:not(.ws-mark)");
  expect(brand, "Clip Factory's own brand mark").not.toBeNull();
  expect(brand!.cls).toBe("brand__mark");
  expect(brand!.text).toBe("");
  expect(brand!.svg).toBe(1);
  expect(brand!.d, "the cut frame").toBe(FRAME);
  expect(brand!.tile, "its bone tile").toBe(CLIPS.tile);
  expect(brand!.tileImage).toBe("none");
  expect(brand!.frame, "its green frame").toBe(CLIPS.letter);
  expect(brand!.dot, "its vermilion light").toBe(CLIPS.dot);
  return brand!;
}

/** Inside Clips Funded, the toggle back to Clip Factory: Clip Factory's real mark, as its .brand__mark draws it. */
function expectClipsMark(m: Mark, brand: NonNullable<Mark>, why: string) {
  expect(m, why).not.toBeNull();
  expect(m!.tag, `${why}: the mark's own tile`).toBe("SPAN");
  expect(m!.svg, why).toBe(1);
  expect(m!.cls, why).toContain("ws-clipmark");
  expect(m!.cls.split(" "), why).not.toContain("ws-mark");
  expect(m!.d, `${why}: the cut frame`).toBe(brand.d);
  expect(m!.tile, `${why}: Clip Factory's tile`).toBe(brand.tile);
  expect(m!.tileImage, why).toBe("none");
  expect(m!.frame, `${why}: Clip Factory's frame`).toBe(brand.frame);
  expect(m!.dot, `${why}: Clip Factory's light`).toBe(brand.dot);
}

test("a phone (375 x 812): the Clips Funded mark on Clip Factory's toggle is warm; in Clips Funded the way back is Clip Factory's real mark", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await on(page);
  await page.goto("/");
  await settle(page);
  const brand = await clipsBrand(page);
  // Clip Factory's top bar: the round toggle that goes to Clips Funded
  const toggle = page.locator("[data-app-pane]:not([hidden]) .ws-switch-host--topbar .ws-round--phone");
  await expect(toggle).toHaveAttribute("aria-label", "Go to Clips Funded");
  expectWarm(await markOf(page, "[data-app-pane]:not([hidden]) .ws-switch-host--topbar .ws-round__mark"), "Clip Factory's phone toggle");
  // over to Clips Funded: its own top bar mark warm, and its toggle back shows Clip Factory's real mark
  await toggle.click();
  await page.waitForURL((u) => u.pathname.startsWith("/stories"), { timeout: 15_000 });
  await storiesReady(page);
  expectWarm(await markOf(page, ".st-top .st-brand__mark"), "Clips Funded's own top bar");
  await expect(page.locator(".st-top .ws-round--phone")).toHaveAttribute("aria-label", "Go to Clip Factory");
  expectClipsMark(await markOf(page, ".st-top .ws-round__mark"), brand, "Clips Funded's phone toggle back");
  // and back: Clip Factory's own brand mark and its toggle exactly as before
  await page.locator(".st-top .ws-round--phone").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/stories"), { timeout: 15_000 });
  await settle(page);
  expect(await clipsBrand(page)).toEqual(brand);
  expectWarm(await markOf(page, "[data-app-pane]:not([hidden]) .ws-switch-host--topbar .ws-round__mark"), "Clip Factory's phone toggle again");
});

/**
 * The dock's toggle stays mounted through a switch and swaps its mark by its class. Each swap is read the moment it
 * happens: how many fades (of its tile, its frame or its light) it started. A fade there showed a bare mark with no tile
 * until a frame was drawn (base.css gives everything a 1 ms transition with less motion), which CI's slow frames held
 * past every check.
 */
async function watchDockSwaps(page: Page) {
  await page.addInitScript(() => {
    const swaps: string[] = [];
    (window as unknown as { __dockSwaps: string[] }).__dockSwaps = swaps;
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as HTMLElement;
        if (!el.classList?.contains("ws-round__mark") || !el.closest(".ws-dock")) continue;
        void getComputedStyle(el).backgroundColor;
        swaps.push(`${el.className}: ${el.getAnimations({ subtree: true }).length} fades`);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["class"] });
  });
}
/** The swaps since the last call. */
const dockSwaps = (page: Page) => page.evaluate(() => (window as unknown as { __dockSwaps: string[] }).__dockSwaps.splice(0));

test("a computer, the sidebar folded (1440 x 900): the dock's round toggle is warm in Clip Factory and Clip Factory's real mark in Clips Funded", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await on(page);
  await watchDockSwaps(page);
  await page.goto("/");
  await settle(page);
  // Clip Factory's own brand in its open sidebar; then the sidebar folded with its own button, so the dock's switch is
  // a round toggle
  const brand = await clipsBrand(page);
  await page.getByRole("button", { name: "Hide menu" }).click();
  await expect(page.getByRole("button", { name: "Show menu" })).toBeVisible();
  await page.waitForTimeout(400);
  const toggle = page.locator(".ws-dock .ws-round");
  await expect(toggle).toHaveAttribute("aria-label", "Go to Clips Funded");
  expectWarm(await markOf(page, ".ws-dock .ws-round__mark"), "the dock's toggle in Clip Factory");
  await dockSwaps(page);
  await toggle.click();
  await page.waitForURL((u) => u.pathname.startsWith("/stories"), { timeout: 15_000 });
  await storiesReady(page);
  // Changed on purpose (the reel look, CONTRACTS §101 S13): the folded rail is 80 px wide, so the shell's switch has
  // its place and the rail's own brand is not drawn beside it.
  await expect(page.locator(".st-rail.is-folded")).toBeVisible();
  expect(await markOf(page, ".st-rail .st-brand__mark"), "the folded rail draws no brand of its own").toBeNull();
  await expect(page.locator(".ws-dock .ws-round")).toHaveAttribute("aria-label", "Go to Clip Factory");
  expectClipsMark(await markOf(page, ".ws-dock .ws-round__mark"), brand, "the dock's toggle in Clips Funded");
  expect(await dockSwaps(page), "the dock's toggle took Clip Factory's mark once, at once").toEqual(["ws-clipmark ws-mark--sized ws-round__mark: 0 fades"]);
  // back in Clip Factory: the warm toggle again, and its own brand exactly as before once its sidebar is open again
  await page.locator(".ws-dock .ws-round").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/stories"), { timeout: 15_000 });
  await settle(page);
  expectWarm(await markOf(page, ".ws-dock .ws-round__mark"), "the dock's toggle in Clip Factory again");
  expect(await dockSwaps(page), "and the warm mark again, once, at once").toEqual(["ws-mark ws-mark--sized ws-round__mark: 0 fades"]);
  await page.getByRole("button", { name: "Show menu" }).click();
  await page.waitForTimeout(400);
  expect(await clipsBrand(page)).toEqual(brand);
});

for (const size of [
  { w: 375, h: 812 },
  { w: 1440, h: 900 },
])
  test(`${size.w} x ${size.h}: the start-up card while Clips Funded's code loads shows the warm mark`, async ({ page }) => {
    await page.setViewportSize({ width: size.w, height: size.h });
    await on(page);
    // Hold Clips Funded's own chunk until the card is measured.
    let release!: () => void;
    const held = new Promise<void>((done) => (release = done));
    await page.route("**/assets/StoriesApp-*.js", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto("/stories");
    const card = page.locator('.boot[aria-label="Loading Clips Funded"]');
    await card.waitFor({ timeout: 30_000 });
    const m = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.boot[aria-label="Loading Clips Funded"] .brand__mark')!;
      const cs = getComputedStyle(el);
      return {
        cls: el.className,
        tile: cs.backgroundColor,
        frame: getComputedStyle(el.querySelector(".mark-glyph__frame")!).fill,
        dot: getComputedStyle(el.querySelector(".mark-glyph__light")!).fill,
        inStories: !!el.closest(".stories-app"),
      };
    });
    expect(m.inStories, "outside Clips Funded's own app").toBe(false);
    expect(m.cls).toContain("ws-mark");
    expect(m.tile, "the cream tile").toBe(WARM.tile);
    expect(m.frame, "the espresso frame").toBe(WARM.letter);
    expect(m.dot, "the orange light").toBe(WARM.dot);
    release();
    await storiesReady(page);
  });

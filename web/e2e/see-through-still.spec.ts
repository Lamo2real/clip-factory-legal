import { expect, test } from "@playwright/test";
import { openColumn, settle } from "./helpers.ts";
import { decode, type Pixels } from "./pixels.ts";

// The see-through desktop window is drawn one way on every frame (CONTRACTS §60 L10, owner 2026-11-29, Review in the
// Mac app: "When I scroll the image or in the sidebar, it's just bugging out. Sometimes it's clear, sometimes it's
// darker... I cannot tolerate any bugs"). In WKWebView every backdrop-filter is a native backdrop layer that WebKit
// regrouped as the page scrolled, so panes flipped between a dark solid green and the clear look. In this look no web
// filter can see the desktop, so none is drawn at all (glass.css; the switch's dim is drawn into its own fill,
// glide.css): nothing about a pane is left for the compositor to decide. This runs in WebKit (the Mac app's engine)
// as well as Chromium, with the page told it is in the desktop app (its window glass, as desktop/ injects it).

// The setup list's open column is part of what is checked; on its own it starts folded (helpers.ts, openColumn).
test.beforeEach(({ page }) => openColumn(page));

/** The part of a screenshot at `box`, in CSS pixels (`scale` screenshot pixels to one: 2 in WebKit's Desktop Safari). */
function crop(p: Pixels, box: { x: number; y: number; width: number; height: number }, scale: number): Pixels {
  const [x, y, width, height] = [box.x, box.y, box.width, box.height].map((v) => Math.round(v * scale)) as [number, number, number, number];
  const bpp = p.data.length / (p.width * p.height);
  const data: number[] = [];
  for (let row = y; row < y + height; row++) for (let i = (row * p.width + x) * bpp; i < (row * p.width + x + width) * bpp; i++) data.push(p.data[i]!);
  return { width, height, data };
}

// One after another: side by side, two of these pages painted in software slow each other past their time.
test.describe.configure({ mode: "default" });

test.use({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as Window & { __CF_DESKTOP__?: boolean; __CF_GLASS__?: string; __CF_TITLEBAR__?: number };
    w.__CF_DESKTOP__ = true;
    w.__CF_GLASS__ = "liquid";
    w.__CF_TITLEBAR__ = 28;
  });
});

for (const path of ["/review", "/", "/library"])
  test(`${path}: no glass draws a backdrop-filter, and the sidebar and panes are the same on every scrolled frame`, async ({ page, browserName }) => {
    // WebKit on the Linux CI runner paints without a GPU, and Home and Library take seconds per painted frame there
    // (main failed all three pages at 90 s, PR #243's ci runs). The checks below are about how each frame looks, not
    // how fast it comes, so WebKit gets more time; Chromium keeps 90 s. How much depends on the runner: on 5 Dec the
    // same code took Home 2.7 min on one runner and ran past 4.5 min on others, where Review also went from 2.3 to
    // 4.2 min (1.8 times slower; the nightly, #269 and #271 all stopped on Home). Home is the densest of the three:
    // about 25 glass cards, each with its layered soft shadow, in one window (Review and Library about 10), painted
    // at Desktop Safari's 2x for the Mac's Retina screen. 2.7 × 1.8 is about 4.9 min, so WebKit gets 7 min.
    test.setTimeout(browserName === "webkit" ? 420_000 : 90_000);
    // Each frame's time (scroll, then screenshot) goes in the report, so a slower runner shows where the time went.
    const took: string[] = [];
    await page.goto(path);
    await settle(page);
    expect(await page.evaluate(() => document.documentElement.classList.contains("see-through")), "the window look").toBe(true);
    const filtered = () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>("body *")).flatMap((el) =>
          [null, "::before", "::after"].flatMap((pseudo) => {
            const s = getComputedStyle(el, pseudo);
            const f = s.backdropFilter || s.getPropertyValue("-webkit-backdrop-filter");
            return f && f !== "none" ? [`${String(el.className).split(" ")[0]}${pseudo ?? ""}: ${f}`] : [];
          }),
        ),
      );
    expect(await filtered()).toEqual([]);
    // The fixed panes the page scrolls past: the sidebar's own empty middle (between its list and its foot, only its
    // glass there) and, where it shows, the setup rail's foot.
    const sidebar = (await page.locator(".sidebar").boundingBox())!;
    const clips = [{ name: "sidebar", x: sidebar.x + 24, y: sidebar.y + 420, width: sidebar.width - 48, height: 120 }];
    // (Home holds the list as its slate card in the page's flow, §100.4: no rail there, so none to wait for.)
    const railBox = page.locator(".setup-todo--rail");
    const rail = (await railBox.count()) > 0 ? await railBox.boundingBox() : null;
    if (rail) clips.push({ name: "setup rail", x: rail.x + 16, y: rail.y + rail.height - 40, width: rail.width - 32, height: 24 });
    // One screenshot a frame holds every strip: each screenshot repaints the whole window, which on CI's Linux WebKit
    // takes seconds, so a second one for the rail put Home and Library right at their time.
    const around = {
      x: Math.floor(Math.min(...clips.map((c) => c.x))),
      y: Math.floor(Math.min(...clips.map((c) => c.y))),
      width: 0,
      height: 0,
    };
    around.width = Math.ceil(Math.max(...clips.map((c) => c.x + c.width))) - around.x;
    around.height = Math.ceil(Math.max(...clips.map((c) => c.y + c.height))) - around.y;
    const first: (Pixels | null)[] = clips.map(() => null);
    const worst = clips.map(() => ({ mean: 0, pixel: 0 }));
    const mean = (p: Pixels) => p.data.reduce((a, v) => a + v, 0) / p.data.length;
    // Each frame scrolls the page itself 260 px (four down, four up, twice), the same steps a mouse wheel takes, and
    // waits until that scrolled frame is painted. Not page.mouse.wheel: in Linux WebKit (CI, painted without a GPU) every
    // synthetic wheel first syncs the scrolling state and waits for a frame, then waits for the UI process to finish
    // the wheel, so 16 of them beside 32 screenshots ran past this test's time on / and /library (and /review only
    // just made it, 1.5 min), each run stopping inside a wheel. A scroll of the page moves every layer the compositor
    // groups exactly as a wheel's does, which is what the owner saw flip, and the check below that it really moved
    // keeps a scroll that went nowhere from passing.
    let top = 0;
    for (let i = 0; i < 16; i++) {
      top += i % 8 < 4 ? 260 : -260;
      const started = Date.now();
      const at = await page.evaluate(async (y) => {
        window.scrollTo({ top: y, behavior: "instant" });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        return document.scrollingElement!.scrollTop;
      }, top);
      expect(Math.round(at), `${path}: frame ${i + 1} scrolled to ${top} px`).toBe(top);
      await page.waitForTimeout(50);
      const shot = Date.now();
      const frame = await decode(page, await page.screenshot({ clip: around, omitBackground: true }));
      took.push(`${shot - started}+${Date.now() - shot}`);
      if (i === 15) test.info().annotations.push({ type: "frame ms (scroll+screenshot)", description: took.join(" ") });
      for (const [k, c] of clips.entries()) {
        const px = crop(frame, { x: c.x - around.x, y: c.y - around.y, width: c.width, height: c.height }, frame.width / around.width);
        const base = first[k] ?? (first[k] = px);
        worst[k]!.mean = Math.max(worst[k]!.mean, Math.abs(mean(px) - mean(base)));
        for (let j = 0; j < px.data.length; j++) worst[k]!.pixel = Math.max(worst[k]!.pixel, Math.abs(px.data[j]! - base.data[j]!));
      }
    }
    // The owner's flip moved a whole pane by dozens of levels (a dark solid green against the clear look). What may move
    // is only what really shows through the glass: a card's soft drop shadow passing behind it (a few levels, measured
    // 7 at most on Review).
    for (const [k, { name }] of clips.entries()) {
      expect(worst[k]!.mean, `${path}: the ${name} keeps one look on every frame (mean)`).toBeLessThan(2);
      expect(worst[k]!.pixel, `${path}: the ${name} keeps one look on every frame (any pixel)`).toBeLessThan(16);
    }
    // Scrolled anywhere, still nothing filtered (no state that comes and goes with the scroll).
    expect(await filtered()).toEqual([]);
  });

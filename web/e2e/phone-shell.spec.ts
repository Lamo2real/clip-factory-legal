import { expect, test, type Browser, type Page } from "@playwright/test";
import { settle } from "./helpers.ts";

// Clip Factory's shell on a phone, and the keyboard's focus ring (docs/CONTRACTS.md §84).
// - The shell's switch in the phone top bar is one fixed box, at the same top and left in Clip Factory and in Clips
//   Funded, also while Clip Factory's own "Set up posting" pill shows: the pill sits in the top bar's row, between
//   the logo and the switch, instead of a strip above it (§45.38 S1, S2).
// - No glass band lies across the top of a phone, even once the page has scrolled (§11.1); the pill floats alone.
// - Tab onto Make clips (a call to action) shows a ring: the bone outline and the shell's --focus shadow (keyboard
//   only, so nothing shows at rest).

type Box = { x: number; y: number; width: number; height: number };

/** A phone with Clips Funded switched on and Clip Factory's setup list not finished (the pill shows). */
async function phone(browser: Browser, width: number): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width, height: 812 }, reducedMotion: "reduce" });
  await ctx.addInitScript(() => {
    localStorage.setItem("cf.storiesPreview", "1");
    localStorage.setItem("cf.stories.prefs", JSON.stringify({ setupShown: ["stories"] }));
  });
  return ctx.newPage();
}

/** The app on screen's own phone switch host. */
const hostBox = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector("[data-app-pane]:not([hidden]) .ws-switch-host--topbar");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y + window.scrollY, width: r.width, height: r.height };
  });

const overlap = (a: Box, b: Box) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;

async function clipsReady(page: Page, path: string) {
  await page.goto(path);
  await settle(page);
  await page.locator("[data-app-pane]:not([hidden]) .ws-switch-host--topbar .live-dot").waitFor();
  await page.locator(".setup-todo__pill").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

async function storiesReady(page: Page, path: string) {
  await page.goto(path);
  await page.locator(".stories-app[data-ws]").waitFor({ timeout: 15_000 });
  await page.waitForFunction(() => !document.querySelector(".st-loading, .boot"), undefined, { timeout: 15_000 });
  await page.locator("[data-app-pane]:not([hidden]) .ws-switch-host--topbar .live-dot").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

for (const width of [375, 320] as const) {
  test(`at ${width}x812 the switch host has the same box on / and /stories, with the Set up posting pill in the row (Library)`, async ({ browser }) => {
    const page = await phone(browser, width);
    await clipsReady(page, "/library"); // Home holds the list as its slate card (§100.4), so the pill is on any other page
    const clips = (await hostBox(page))!;
    expect(clips, "Clip Factory's switch host").not.toBeNull();

    // The pill is in the top bar's own row: level with it, clear of the logo and of the switch, inside the screen.
    const bar = (await page.locator('[data-app-pane="clips"] .topbar').boundingBox())!;
    const pill = (await page.locator(".setup-todo__pill").boundingBox())!;
    expect(Math.abs(pill.y + pill.height / 2 - (bar.y + bar.height / 2)), "the pill is level with the top bar").toBeLessThanOrEqual(1);
    expect(pill.height, "a full phone tap").toBeGreaterThanOrEqual(44);
    expect(pill.x).toBeGreaterThanOrEqual(0);
    expect(overlap(pill, { ...clips, y: clips.y - (await page.evaluate(() => window.scrollY)) }), "the pill clears the switch").toBe(false);
    expect(pill.x + pill.width + 4, "4 px of air before the switch").toBeLessThanOrEqual(clips.x + 0.5);
    const brand = await page.locator('[data-app-pane="clips"] .topbar .brand').boundingBox();
    if (brand) expect(overlap(pill, brand), "the pill clears the logo").toBe(false);
    await expect(page.locator(".setup-todo__pill")).toContainText("Set up posting");
    expect(await page.locator(".setup-todo__pill").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    // The page starts right under the top bar: no strip is kept above it on a phone.
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--todo-top").trim())).toBe("0px");

    await storiesReady(page, "/stories");
    const stories = (await hostBox(page))!;
    expect(stories, "Clips Funded's switch host").not.toBeNull();
    for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(stories[k] - clips[k]), `${k}: ${clips[k]} vs ${stories[k]}`).toBeLessThanOrEqual(0.5);
    await page.context().close();
  });
}

test("on a phone no glass band lies across the top once the page scrolls; the pill stays on screen by itself", async ({ browser }) => {
  const page = await phone(browser, 375);
  await clipsReady(page, "/library"); // Home holds the list as its slate card (§100.4), so the pill is on any other page
  for (const y of [0, 400, 99_999]) {
    await page.evaluate((to) => window.scrollTo(0, to), y);
    await page.waitForFunction((to) => (to === 0 ? window.scrollY === 0 : window.scrollY > 0), y);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
    const state = await page.evaluate(() => {
      const bar = document.querySelector<HTMLElement>(".setup-todo-bar");
      const glass = bar?.querySelector<HTMLElement>(".setup-todo-bar__glass");
      const p = document.querySelector(".setup-todo__pill")!.getBoundingClientRect();
      return {
        band: !!bar && bar.checkVisibility() && !!glass && glass.checkVisibility({ opacityProperty: true }),
        pillOnScreen: p.top >= 0 && p.bottom <= innerHeight && p.left >= 0 && p.right <= innerWidth,
      };
    });
    expect(state.band, `scrolled to ${y}: no band`).toBe(false);
    expect(state.pillOnScreen, `scrolled to ${y}: the pill shows`).toBe(true);
  }
  await page.context().close();
});

test("Tab onto Make clips shows a ring", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await settle(page);
  const make = page.getByRole("button", { name: "Make clips" });
  await expect(make).toBeVisible();
  // Tabs forward until Make clips has the focus.
  for (let i = 0; i < 80 && !(await make.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(make).toBeFocused();
  // Read where it rests: the button's own shadow transition has ended.
  await expect.poll(() => make.evaluate((el) => el.getAnimations().length)).toBe(0);
  const ring = await make.evaluate((el) => {
    const s = getComputedStyle(el);
    return { visible: el.matches(":focus-visible"), style: s.outlineStyle, width: parseFloat(s.outlineWidth), colour: s.outlineColor, shadow: s.boxShadow };
  });
  expect(ring.visible).toBe(true);
  expect(ring.style).toBe("solid");
  expect(ring.width).toBeGreaterThanOrEqual(2);
  // The ink outline and the white and blue focus rings stay visible on the light page.
  expect(ring.colour).toBe("rgb(21, 22, 27)");
  // The shell's --focus ring is in front of the button's own light: its white and blue spreads.
  expect(ring.shadow).toContain("0px 0px 0px 3px");
  expect(ring.shadow).toContain("0px 0px 0px 5.5px");
});

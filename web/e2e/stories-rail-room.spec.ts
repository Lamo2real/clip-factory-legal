import { expect, test, type Page } from "@playwright/test";
import { asMacWindow } from "./desktopWindow.ts";

// Clip Factory Stories' rail in short windows (owner, 23 Nov: the switch never covers anything). The shell's fixed
// workspace switch and Live chip (app/WorkspaceDock.tsx) sit over the rail's foot: the rail's list of pages ends above
// their box (--ws-dock-room) at every size and scrolls when it needs more room. Wherever its twelve pages fit at 40 px
// (524 px of the list's own room: from 846 px high in a browser, from 822 px in the Mac app) they all show with no
// scrolling; in a shorter window the list scrolls, the chosen page is scrolled into view, and every page can be
// scrolled to and clicked, never the switch in its place. A row is never lower than 40 px, and from 894 px high in a
// browser (so at 1440 × 900) it is a 44 px target. §101 S13 (2026-12-16): the sidebar's pages stand in sections (Make,
// Check, Talk); where their names no longer fit (under 670 px of room) the sections keep only their air, so the rows
// stay 44 px down to 566 px of room; this file checks those numbers.

async function on(page: Page) {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await page.locator(".st-rail .st-rail__item.is-active").waitFor({ timeout: 15_000 });
  await page.locator(".ws-dock .live-dot").waitFor({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

/** The list's visible box against the top of the shell's dock parts (the switch, else the Live chip). */
async function room(page: Page) {
  return page.evaluate(() => {
    const list = document.querySelector<HTMLElement>(".st-rail .st-rail__list")!;
    const r = list.getBoundingClientRect();
    const parts = [...document.querySelectorAll(".ws-dock .ws-switch, .ws-dock .live-dot")].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0);
    const cs = getComputedStyle(list);
    // the list's own room (its box less its padding) and how tall its rows are
    const room = list.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const row = document.querySelector<HTMLElement>(".st-rail .st-rail__item")!.getBoundingClientRect().height;
    // the room between each page's link and the next one's (the pages stay packed under the brand: --st-gap-control)
    const links = [...document.querySelectorAll<HTMLElement>(".st-rail .st-rail__item")].map((a) => a.getBoundingClientRect());
    const gaps = links.slice(1).map((b, i) => Math.round((b.top - links[i]!.bottom) * 10) / 10);
    const gap = parseFloat(getComputedStyle(list).rowGap);
    return { bottom: r.bottom, dockTop: Math.min(...parts.map((b) => b.top)), scrolls: list.scrollHeight > list.clientHeight + 1, room, row, gaps, gap };
  });
}

/** The rows' height in this much of the list's own room (§101 S13, the sidebar's sections): 44 px where the twelve and
 * their sections' air fit at 44 (12 × 44 + 4 × 2 + 15 × 2 = 566 px), else 40 px, never lower (st-frame.css). */
const rowFor = (room: number) => (room >= 566 ? 44 : 40);
/** The least room in which all twelve pages and their sections' air show with no scrolling (40 px rows: 518 px). */
const FITS = 518;
/** Between two pages: the 2 px gap (--s8), or across a section its name (at most 32 px) and the gap either side. */
const gapOk = (g: number) => g === 2 || (g >= 6 && g <= 36);

/** Each page of the rail, scrolled into the list's view, is itself at its centre (nothing of the shell over it). */
async function reachable(page: Page) {
  return page.evaluate(() => {
    const list = document.querySelector<HTMLElement>(".st-rail .st-rail__list")!;
    const out: string[] = [];
    for (const a of document.querySelectorAll<HTMLElement>(".st-rail .st-rail__item")) {
      a.scrollIntoView({ block: "nearest" });
      const b = a.getBoundingClientRect();
      const l = list.getBoundingClientRect();
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (!hit || !a.contains(hit) || b.top < l.top - 0.5 || b.bottom > l.bottom + 0.5) out.push(`${a.textContent?.trim()} (${hit?.className ?? "nothing"})`);
    }
    list.scrollTop = 0;
    return out;
  });
}

for (const [w, h] of [
  [1024, 768],
  [1366, 768],
  [1280, 800],
  [1280, 720],
  // just over the old 820 px breakpoint, where 48 px rows came back before the pages fit at 48 (the review: the
  // list scrolled and Settings was cut at its end from 821 to 837 px high)
  [1280, 821],
  [1280, 830],
  [1280, 837],
  [1280, 840],
  [1920, 845],
  // the first height where all twelve fit at 40 px with no scrolling (524 px of room)
  [1280, 846],
  [1440, 900],
  // tall windows, where the list has far more room than its pages need (they stay packed under the brand)
  [1920, 1080],
  [1440, 1200],
] as const)
  test(`${w}x${h}: the rail's pages end above the switch, every one can be reached, the chosen one is in view`, async ({ page }) => {
    await on(page);
    await page.setViewportSize({ width: w, height: h });
    // Social accounts' list and a platform's own page (the rail marks Social accounts on both).
    for (const path of ["/stories", "/stories/settings/ai", "/stories/connections", "/stories/connections/youtube"]) {
      await open(page, path);
      const r = await room(page);
      expect(r.bottom, `${path}: the list ends above the switch`).toBeLessThanOrEqual(r.dockTop);
      // All twelve fit with no scrolling wherever 40 px rows can (12 × 40 + 11 × 4 = 524 px of room), and a browser
      // window has that room from 846 px high (Series and Cars made the rail 12 pages; shorter windows scroll the list)
      if (r.room >= FITS) expect(r.scrolls, `${path}: all the pages fit in ${r.room} px of room`).toBe(false);
      if (h >= 846) expect(r.room, `${path}: room for all the pages from 846 px high`).toBeGreaterThanOrEqual(524);
      // §101 S13: 44 px rows wherever the twelve and their sections' air fit at 44 (566 px of room), the lower 40 px only
      // where not, and from 894 px high (so at 900) they are still 44 px targets
      expect(r.row, `${path}: rows of ${r.row} px in ${r.room} px of room`).toBe(rowFor(r.room));
      expect(r.row, `${path}: never under 40 px`).toBeGreaterThanOrEqual(40);
      if (h >= 894) expect(r.row, `${path}: 44 px targets from 894 px high`).toBeGreaterThanOrEqual(44);
      // The pages packed under the head, 2 px apart in a section, never spread down the rail's room.
      expect(r.gap, `${path}: the rows' gap`).toBe(2);
      expect(r.gaps.filter((g) => !gapOk(g)), `${path}: the room between the pages`).toEqual([]);
      // The chosen page is wholly inside the list's view as the page opens, nothing scrolled by hand.
      const shown = await page.evaluate(() => {
        const list = document.querySelector<HTMLElement>(".st-rail .st-rail__list")!.getBoundingClientRect();
        const a = document.querySelector<HTMLElement>(".st-rail .st-rail__item.is-active")!.getBoundingClientRect();
        return a.top >= list.top - 0.5 && a.bottom <= list.bottom + 0.5;
      });
      expect(shown, `${path}: the chosen page is in view`).toBe(true);
      expect(await reachable(page), `${path}: every page can be reached`).toEqual([]);
    }
    // A real click on the last page (Settings) opens it, never Clip Factory.
    await open(page, "/stories");
    const last = page.locator(".st-rail .st-rail__item").last();
    await last.scrollIntoViewIfNeeded();
    await last.click();
    await expect(page).toHaveURL(/\/stories\/settings/);
  });

// The Mac app lays its 28 px title bar over the page, so the rail starts lower: the rows follow the list's own room, not
// the window's height, so its pages fit there too wherever 40 px rows can (from 822 px high), at 44 px from 870 px and
// at 48 px where 48 fit (from 918 px); a shorter window scrolls the list, every page still reachable.
for (const [w, h] of [
  [1280, 800],
  [1280, 822],
  [1280, 850],
  [1280, 866],
  [1440, 900],
] as const)
  test(`the Mac app, ${w}x${h}: the rail's pages end above the switch, every one can be reached, at 44 px where they fit`, async ({ page }) => {
    await asMacWindow(page);
    await on(page);
    await page.setViewportSize({ width: w, height: h });
    for (const path of ["/stories", "/stories/connections", "/stories/connections/youtube"]) {
      await open(page, path);
      const r = await room(page);
      expect(r.bottom, `${path}: the list ends above the switch`).toBeLessThanOrEqual(r.dockTop);
      if (r.room >= FITS) expect(r.scrolls, `${path}: all the pages fit in ${r.room} px of room`).toBe(false);
      if (h >= 822) expect(r.room, `${path}: room for all the pages from 822 px high`).toBeGreaterThanOrEqual(524);
      expect(r.row, `${path}: rows of ${r.row} px in ${r.room} px of room`).toBe(rowFor(r.room));
      expect(r.gaps.filter((g) => !gapOk(g)), `${path}: the room between the pages`).toEqual([]);
      expect(await reachable(page), `${path}: every page can be reached`).toEqual([]);
    }
  });

// §45.38 S1 and S2 with §101 S13: the shell's switch follows the one fold both apps read (prefs.sidebarCollapsed). On a
// tablet the column starts folded (the 80 px rail), so the switch is the folded one, inside the rail, over no page.
test("820x1180 (a tablet): the shell's switch fits inside the folded rail", async ({ page }) => {
  await on(page);
  await page.setViewportSize({ width: 820, height: 1180 });
  await open(page, "/stories");
  await expect(page.locator(".st-rail")).toHaveClass(/is-folded/);
  const fit = await page.evaluate(() => {
    const rail = document.querySelector(".st-rail")!.getBoundingClientRect();
    const sw = document.querySelector(".ws-dock .ws-switch-host--dock")!.getBoundingClientRect();
    return { rail: [rail.left, rail.right], sw: [sw.left, sw.right], inside: sw.left >= rail.left - 0.5 && sw.right <= rail.right + 0.5 && sw.width > 0 };
  });
  expect(fit.inside, `the switch ${JSON.stringify(fit.sw)} inside the rail ${JSON.stringify(fit.rail)}`).toBe(true);
});

// An iPhone 17 on its side (874 x 402, a finger): Clips Funded keeps the phone's bars, and its switch is the one in its
// top bar, on screen, never the dock's under the screen's bottom edge.
test.describe("a phone on its side", () => {
  test.use({ viewport: { width: 874, height: 402 }, hasTouch: true, isMobile: true });
  test("874x402: the workspace switch is in the top bar, on screen", async ({ page }) => {
    await on(page);
    await page.goto("/stories");
    await page.locator(".st-tabbar").waitFor({ timeout: 15_000 });
    await expect(page.locator(".ws-dock")).toBeHidden();
    const sw = page.locator(".st-top .ws-switch-host--topbar");
    await expect(sw).toBeVisible();
    await expect(sw).toBeInViewport();
  });
});

import { expect, test, type Page } from "@playwright/test";
import { asMacWindow } from "./desktopWindow.ts";

// Clip Factory Stories' rail in short windows (owner, 23 Nov: the switch never covers anything). The shell's fixed
// workspace switch and Live chip (app/WorkspaceDock.tsx) sit over the rail's foot: the rail's list of pages ends above
// their box (--ws-dock-room) at every size and scrolls when it needs more room. A row is always a 44 px target (calm
// UI). Wherever the twelve fit at 44 px (528 px of the list's own room: from 846 px high in a browser, from 822 px in
// the Mac app) they all show with no scrolling; in a shorter window the list scrolls, Social accounts and Settings stay
// pinned at its foot, the chosen page is scrolled into view, and every page can be scrolled to and clicked, never the
// switch in its place. §101 S13 (2026-12-16): the sidebar's pages stand in sections (Make, Check, Talk); where their
// names no longer fit (under 670 px of room) the sections keep only their air, and under 566 px not even that.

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
    // the room between each page's link and the next one's (the pages stay packed under the brand: --st-gap-control);
    // never between a page that scrolls and a pinned one, which stands over the scrolled list
    const items = [...document.querySelectorAll<HTMLElement>(".st-rail .st-rail__item")];
    const links = items.map((a) => a.getBoundingClientRect());
    const pinned = items.map((a) => getComputedStyle(a.closest("li")!).position === "sticky");
    const gaps = links.slice(1).flatMap((b, i) => (pinned[i] === pinned[i + 1] ? [Math.round((b.top - links[i]!.bottom) * 10) / 10] : []));
    const gap = parseFloat(getComputedStyle(list).rowGap);
    // the pinned pages as they stand: wholly inside the list's view, whatever is scrolled
    const held = links.filter((_, i) => pinned[i]).map((b) => b.top >= r.top - 0.5 && b.bottom <= r.bottom + 0.5);
    return { bottom: r.bottom, dockTop: Math.min(...parts.map((b) => b.top)), scrolls: list.scrollHeight > list.clientHeight + 1, room, row, gaps, gap, held };
  });
}

/** The least room in which all twelve pages show with no scrolling, 12 rows of 44 px (st-frame.css). */
const FITS = 528;
/** Between two pages: the 2 px gap (--s8), none in a short window, or across a section its name (at most 32 px) and the
 * gap either side. */
const gapOk = (g: number) => g === 0 || g === 2 || (g >= 6 && g <= 36);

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
  // the first height where all twelve fit at 44 px with no scrolling (528 px of room)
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
      // All twelve fit with no scrolling wherever 44 px rows can (528 px of room), and a browser window has that room
      // from 846 px high (Series and Cars made the rail 12 pages; shorter windows scroll the list)
      if (r.room >= FITS) expect(r.scrolls, `${path}: all the pages fit in ${r.room} px of room`).toBe(false);
      if (h >= 846) expect(r.room, `${path}: room for all the pages from 846 px high`).toBeGreaterThanOrEqual(FITS);
      expect(r.row, `${path}: 44 px targets at every height (${r.room} px of room)`).toBe(44);
      // A window too short for the twelve keeps Social accounts and Settings on screen.
      if (r.room < FITS) expect(r.held, `${path}: the two pinned pages are in view`).toEqual([true, true]);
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
// the window's height, so its pages all fit there too from 822 px high; a shorter window scrolls the list, the last two
// pinned, every page still reachable.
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
      if (h >= 822) expect(r.room, `${path}: room for all the pages from 822 px high`).toBeGreaterThanOrEqual(FITS);
      expect(r.row, `${path}: 44 px targets (${r.room} px of room)`).toBe(44);
      if (r.room < FITS) expect(r.held, `${path}: the two pinned pages are in view`).toEqual([true, true]);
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

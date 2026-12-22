import { expect, test } from "@playwright/test";
import { settle } from "./helpers.ts";

// The navigation per device (docs/CONTRACTS.md §100.3, ADR-167): <html data-nav> from the window's size and pointer;
// on a phone the floating icon-only tab bar (§103: no words on it, each tab named for screen readers) and Ask's circle
// beside it, on a tablet the folded rail with
// its words, on a computer the sidebar. Playwright does not emulate the safe areas, so the bar floats its 8 px floor.

test.describe("iPhone 17 (402 x 874)", () => {
  test.use({ viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true });

  test("the tab bar is one edge-to-edge bar on the bottom, 52 tall, and Ask is its sixth cell", async ({ page }) => {
    await page.goto("/");
    await settle(page);
    expect(await page.evaluate(() => document.documentElement.dataset.nav)).toBe("tabbar");
    // Redrawn 2026-12-18 (§103): flush with the bottom and both sides, no circles. Playwright does not emulate the safe
    // areas, so the home indicator's room is 0 here.
    const bar = (await page.locator("nav.tabbar").boundingBox())!;
    expect(bar.height).toBeCloseTo(52, 0);
    expect(bar.y + bar.height).toBeCloseTo(874, 0);
    expect(bar.x).toBeCloseTo(0, 0);
    expect(bar.width).toBeCloseTo(402, 0);
    const ask = (await page.getByRole("button", { name: "Ask Clip Factory" }).boundingBox())!;
    expect(Math.abs(ask.width - 402 / 6)).toBeLessThanOrEqual(1);
    expect(ask.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(ask.y + ask.height - (bar.y + bar.height))).toBeLessThanOrEqual(1);
    expect(Math.abs(ask.x + ask.width - 402)).toBeLessThanOrEqual(1);
    // The Ask cell shows its mark alone, like the tabs (§103).
    await expect(page.locator(".help-launcher__word")).toBeHidden();
    // No sidebar, and no plate on the top bar (no band across the top, ever).
    await expect(page.locator("nav.sidebar")).toBeHidden();
    // Five tabs, each one sixth of the bar wide with its icon centred in it, no visible word, and its name for screen
    // readers.
    const tabs = page.locator("nav.tabbar .tabbar__item");
    await expect(tabs).toHaveCount(5);
    const names = [/^Home$/, /^Review/, /^Library$/, /^Money$/, /^More/];
    for (const [i, t] of (await tabs.all()).entries()) {
      const b = (await t.boundingBox())!;
      expect(b.width).toBeGreaterThanOrEqual(48);
      expect(b.height).toBeGreaterThanOrEqual(44);
      await expect(t).toHaveAccessibleName(names[i]!);
      expect((await t.innerText()).replace(/\d+/g, "").trim()).toBe("");
      const icon = (await t.locator("svg").first().boundingBox())!;
      expect(Math.abs(icon.x + icon.width / 2 - (b.x + b.width / 2))).toBeLessThanOrEqual(1);
      expect(Math.abs(icon.y + icon.height / 2 - (b.y + b.height / 2))).toBeLessThanOrEqual(1);
      // Inside the bar, never past its edge.
      expect(b.y).toBeGreaterThanOrEqual(bar.y);
      expect(b.y + b.height).toBeLessThanOrEqual(bar.y + bar.height);
    }
  });

  test("the chosen tab has aria-current and its accent dot; More's sheet traps focus and Escape closes it", async ({ page }) => {
    await page.goto("/review");
    await settle(page);
    const bar = page.locator("nav.tabbar");
    const review = bar.getByRole("link", { name: /^Review/ });
    await expect(review).toHaveAttribute("aria-current", "page");
    await expect(bar.locator("[aria-current='page']")).toHaveCount(1);
    const more = bar.getByRole("button", { name: /^More/ });
    await more.click();
    const sheet = page.getByRole("dialog", { name: "More" });
    await expect(sheet).toBeVisible();
    // A small menu sized to its tiles, standing just above the bar with its right edge on the More tab's (§103 P7), never a
    // half-screen sheet; its tiles all the same height.
    await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const menu = (await sheet.boundingBox())!;
    const barBox = (await bar.boundingBox())!;
    const moreBox = (await more.boundingBox())!;
    expect(menu.height).toBeLessThanOrEqual(140);
    expect(menu.y + menu.height).toBeLessThanOrEqual(barBox.y - 4);
    // Its right edge sits over the More tab's right edge (the bar itself is edge to edge).
    expect(Math.abs(menu.x + menu.width - (moreBox.x + moreBox.width))).toBeLessThanOrEqual(1);
    const heights = await sheet.locator(".more-sheet__item").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(new Set(heights).size).toBe(1);
    await expect(sheet.getByRole("link", { name: /^Jobs/ })).toBeFocused();
    await expect(sheet.getByRole("link", { name: "Settings" })).toBeVisible();
    // Tab goes round inside the sheet, never out to the page.
    const inside = sheet.locator("a");
    const n = await inside.count();
    for (let i = 0; i < n + 1; i++) {
      await page.keyboard.press("Tab");
      expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(more).toBeFocused();
    // Settings from More: the page opens, and More is the lit tab.
    await more.click();
    await page.getByRole("dialog", { name: "More" }).getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings/);
    await expect(more).toHaveClass(/is-active/);
  });

  test("the page keeps room under its last control for the bar", async ({ page }) => {
    await page.goto("/settings");
    await settle(page);
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    const bar = (await page.locator("nav.tabbar").boundingBox())!;
    const last = await page.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>("main a, main button, main input")].filter((el) => el.getClientRects().length);
      return all.at(-1)!.getBoundingClientRect().bottom;
    });
    expect(last).toBeLessThanOrEqual(bar.y);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingBottom)).not.toBe("auto");
  });
});

test.describe("tablet (768 x 1024)", () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test("the rail with words, no tab bar and no top bar, and the page gets its room", async ({ page }) => {
    await page.goto("/");
    await settle(page);
    expect(await page.evaluate(() => document.documentElement.dataset.nav)).toBe("rail");
    const rail = page.locator("nav.sidebar");
    await expect(rail).toHaveClass(/is-collapsed/);
    await expect.poll(async () => Math.round((await rail.boundingBox())!.width)).toBe(80);
    await expect(page.locator("nav.tabbar")).toBeHidden();
    await expect(page.locator("header.topbar")).toBeHidden();
    for (const word of ["Home", "Review", "Library", "Stats", "Jobs", "Money", "Settings"]) {
      const label = rail.locator(".sidebar__list .sidebar__label", { hasText: new RegExp(`^${word}$`) });
      await expect(label).toBeVisible();
      const b = (await label.boundingBox())!;
      const r = (await rail.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(r.x);
      expect(b.x + b.width).toBeLessThanOrEqual(r.x + r.width);
    }
    const main = (await page.locator("main").boundingBox())!;
    expect(main.width).toBeGreaterThanOrEqual(600);
    // The owner's own choice holds from then on: opened, it stays open after a reload.
    await rail.getByRole("button", { name: "Show menu" }).click();
    await expect(rail).not.toHaveClass(/is-collapsed/);
    await page.reload();
    await settle(page);
    await expect(page.locator("nav.sidebar")).not.toHaveClass(/is-collapsed/);
  });
});

for (const size of [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]) {
  test.describe(`computer (${size.width} x ${size.height})`, () => {
    test.use({ viewport: size });

    test("the open sidebar: a tile per row, the accent dot on the chosen one", async ({ page }) => {
      await page.goto("/library");
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.dataset.nav)).toBe("sidebar");
      const side = page.locator("nav.sidebar");
      await expect(side).not.toHaveClass(/is-collapsed/);
      await expect.poll(async () => Math.round((await side.boundingBox())!.width)).toBe(252);
      await expect(side.locator(".sidebar__list .icon-tile--28")).toHaveCount(7);
      const chosen = side.locator(".sidebar__item[aria-current='page']");
      await expect(chosen).toHaveAttribute("href", "/library");
      await expect(page.locator("nav.tabbar")).toBeHidden();
    });
  });
}

import { expect, test } from "@playwright/test";
import { settle } from "./helpers.ts";

// The navigation per device (docs/CONTRACTS.md §100.3, ADR-167): <html data-nav> from the window's size and pointer;
// on a phone the floating tab bar with a word on every tab and Ask's circle beside it, on a tablet the folded rail with
// its words, on a computer the sidebar. Playwright does not emulate the safe areas, so the bar floats its 8 px floor.

test.describe("iPhone 17 (402 x 874)", () => {
  test.use({ viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true });

  test("the tab bar floats 8 px off the bottom, 62 tall, and Ask's circle shares its bottom line", async ({ page }) => {
    await page.goto("/");
    await settle(page);
    expect(await page.evaluate(() => document.documentElement.dataset.nav)).toBe("tabbar");
    const bar = (await page.locator("nav.tabbar").boundingBox())!;
    expect(bar.height).toBeCloseTo(62, 0);
    expect(bar.y + bar.height).toBeCloseTo(874 - 8, 0);
    expect(bar.x).toBeCloseTo(16, 0);
    const ask = (await page.getByRole("button", { name: "Ask Clip Factory" }).boundingBox())!;
    expect(ask.width).toBeCloseTo(62, 0);
    expect(ask.height).toBeCloseTo(62, 0);
    expect(Math.abs(ask.y + ask.height - (bar.y + bar.height))).toBeLessThanOrEqual(1);
    expect(ask.x - (bar.x + bar.width)).toBeCloseTo(8, 0);
    expect(402 - (ask.x + ask.width)).toBeCloseTo(16, 0);
    await expect(page.getByRole("button", { name: "Ask Clip Factory" })).toContainText("Ask");
    // No sidebar, and no plate on the top bar (no band across the top, ever).
    await expect(page.locator("nav.sidebar")).toBeHidden();
    // Five tabs of at least 48 by 48, each with its word.
    const tabs = page.locator("nav.tabbar .tabbar__item");
    await expect(tabs).toHaveCount(5);
    for (const t of await tabs.all()) {
      const b = (await t.boundingBox())!;
      expect(b.width).toBeGreaterThanOrEqual(48);
      expect(b.height).toBeGreaterThanOrEqual(48);
      await expect(t.locator(".tabbar__label")).toBeVisible();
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
    for (const word of ["Home", "Review", "Library", "Jobs", "Money", "Settings"]) {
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
      await expect(side.locator(".sidebar__list .icon-tile--28")).toHaveCount(6);
      const chosen = side.locator(".sidebar__item[aria-current='page']");
      await expect(chosen).toHaveAttribute("href", "/library");
      await expect(page.locator("nav.tabbar")).toBeHidden();
    });
  });
}

import { expect, test } from "@playwright/test";
import { settle } from "./helpers.ts";

// §115 positions Ask in the brand row above a floating five-tab bar.

test.describe("iPhone 17 (402 x 874)", () => {
  test.use({ viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true });

  test("the 64 px bar floats above the bottom and Ask sits in the brand row", async ({ page }) => {
    await page.goto("/");
    await settle(page);
    expect(await page.evaluate(() => document.documentElement.dataset.nav)).toBe("tabbar");
    const bar = (await page.locator("nav.tabbar").boundingBox())!;
    expect(bar.height).toBeCloseTo(64, 0);
    expect(bar.y + bar.height).toBeCloseTo(874 - 9, 0);
    expect(bar.x).toBeCloseTo(20, 0);
    expect(bar.width).toBeCloseTo(402 - 40, 0);
    const ask = (await page.getByRole("button", { name: "Ask Clip Factory" }).boundingBox())!;
    const row = (await page.locator(".topbar").boundingBox())!;
    expect(ask.width).toBeCloseTo(44, 0);
    expect(ask.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(ask.y + ask.height / 2 - (row.y + row.height / 2))).toBeLessThanOrEqual(1);
    expect(ask.x + ask.width).toBeCloseTo(402 - 16 - 118 - 4, 0);
    await expect(page.locator(".help-launcher__word")).toBeHidden();
    // No sidebar, and no plate on the top bar (no band across the top, ever).
    await expect(page.locator("nav.sidebar")).toBeHidden();
    // Each tab centres its icon and label as a pair.
    const tabs = page.locator("nav.tabbar .tabbar__item");
    await expect(tabs).toHaveCount(5);
    const names = [/^Home$/, /^Review/, /^Library$/, /^Money$/, /^More/];
    for (const [i, t] of (await tabs.all()).entries()) {
      const b = (await t.boundingBox())!;
      expect(b.width).toBeGreaterThanOrEqual(48);
      expect(b.height).toBeGreaterThanOrEqual(44);
      await expect(t).toHaveAccessibleName(names[i]!);
      const label = t.locator(".tabbar__label");
      await expect(label).toBeVisible();
      await expect(label).toHaveText(names[i]!);
      const word = (await label.boundingBox())!;
      expect(b.width).toBeCloseTo((bar.width - 15) / 5, 0);
      const icon = (await t.locator("svg").first().boundingBox())!;
      expect(Math.abs(icon.x + icon.width / 2 - (b.x + b.width / 2))).toBeLessThanOrEqual(1);
      expect(Math.abs((icon.y + word.y + word.height) / 2 - (b.y + b.height / 2))).toBeLessThanOrEqual(1);
      // Inside the bar, never past its edge.
      expect(b.y).toBeGreaterThanOrEqual(bar.y);
      expect(b.y + b.height).toBeLessThanOrEqual(bar.y + bar.height);
    }
  });

  test("the chosen tab has aria-current and its blue icon; More's sheet traps focus and Escape closes it", async ({ page }) => {
    await page.goto("/review");
    await settle(page);
    const bar = page.locator("nav.tabbar");
    const review = bar.getByRole("link", { name: /^Review/ });
    await expect(review).toHaveAttribute("aria-current", "page");
    await expect(bar.locator("[aria-current='page']")).toHaveCount(1);
    await expect(review.locator(".tabbar__icon")).toHaveCSS("color", "rgb(43, 85, 214)");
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
    // Its right edge sits over the More tab's right edge.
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
    for (const word of ["Home", "Review", "Library", "Statistics", "Jobs", "Money", "Settings"]) {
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

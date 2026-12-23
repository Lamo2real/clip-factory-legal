import { expect, test } from "@playwright/test";
import { SETTINGS_ROUTES, settle } from "./helpers.ts";

test.describe("phones", () => {
  // §115 puts Ask in the brand row and gives each tab an icon and a visible name.
  for (const width of [320, 360, 375, 402]) {
    test(`bottom bar shows an icon on every tab, and its name to screen readers, at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      await settle(page);
      const bar = page.locator("nav.tabbar");
      await expect(bar).toBeVisible();
      await expect(page.locator("nav.sidebar")).toBeHidden();
      const items = bar.locator(".tabbar__item");
      // Home, Review, Library, Money, More.
      await expect(items).toHaveCount(5);
      const words = [/^Home$/, /^Review/, /^Library$/, /^Money$/, /^More/];
      const b = (await bar.boundingBox())!;
      for (const [i, item] of (await items.all()).entries()) {
        // Check the printed label independently of the accessible name.
        await expect(item).toHaveAccessibleName(words[i]!);
        await expect(item.locator(".tabbar__label")).toBeVisible();
        await expect(item.locator(".tabbar__label")).toHaveText(words[i]!);
        await expect(item.locator("svg").first()).toBeVisible();
        const box = (await item.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(48);
        expect(box.height).toBeGreaterThanOrEqual(44);
        // Inside the bar, never past its edge.
        expect(box.x).toBeGreaterThanOrEqual(b.x);
        expect(box.x + box.width).toBeLessThanOrEqual(b.x + b.width);
      }
      expect(b.x).toBeCloseTo(20, 0);
      expect(b.x + b.width).toBeCloseTo(width - 20, 0);
      const list = (await bar.locator(".tabbar__list").boundingBox())!;
      expect(list.width).toBeCloseTo(b.width - 15, 0);
      const centres = (await items.all()).map(async (i) => {
        const r = (await i.boundingBox())!;
        return r.x + r.width / 2;
      });
      const xs = await Promise.all(centres);
      for (const [i, x] of xs.entries()) expect(Math.abs(x - list.x - (list.width / 5) * (i + 0.5))).toBeLessThanOrEqual(1);
      const ask = (await page.locator(".help-launcher").boundingBox())!;
      const row = (await page.locator(".topbar").boundingBox())!;
      expect(Math.abs(ask.y + ask.height / 2 - (row.y + row.height / 2))).toBeLessThanOrEqual(1);
      expect(ask.height).toBeGreaterThanOrEqual(44);
      expect(await items.first().evaluate((e) => getComputedStyle(e).borderRadius)).toBe("999px");
      await bar.getByRole("link", { name: /^Review/ }).click();
      await expect(page).toHaveURL(/\/review$/);
      await expect(bar.getByRole("link", { name: /^Review/ })).toHaveAttribute("aria-current", "page");
      await bar.getByRole("link", { name: "Money" }).click();
      await expect(page).toHaveURL(/\/money$/);
      await expect(bar.getByRole("link", { name: "Money" })).toHaveAttribute("aria-current", "page");
      // More opens its sheet; Jobs there goes to Jobs, and then More is the lit tab.
      await bar.getByRole("button", { name: /^More/ }).click();
      const sheet = page.getByRole("dialog", { name: "More" });
      await expect(sheet).toBeVisible();
      await sheet.getByRole("link", { name: /^Jobs/ }).click();
      await expect(page).toHaveURL(/\/jobs$/);
      await expect(sheet).toBeHidden();
      await expect(bar.getByRole("button", { name: /^More/ })).toHaveClass(/is-active/);
    });
  }
});

test("the sidebar folds to the rail with words on desktop and remembers it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await settle(page);
  const sidebar = page.locator("nav.sidebar");
  await expect(sidebar).toBeVisible();
  await expect(page.locator("nav.tabbar")).toBeHidden();
  await expect(sidebar.getByText("Library")).toBeVisible();
  const wide = (await sidebar.boundingBox())!.width;

  await sidebar.getByRole("button", { name: "Hide menu" }).click();
  await expect(sidebar).toHaveClass(/is-collapsed/);
  // The width animates; wait for it to settle rather than for a fixed time (CI machines are slower).
  await expect.poll(async () => (await sidebar.boundingBox())!.width, { timeout: 10_000 }).toBeLessThan(wide / 2);
  // The rail keeps every word, under its icon (§100.3), inside the rail.
  const word = sidebar.getByText("Library", { exact: true });
  await expect(word).toBeVisible();
  const w = (await word.boundingBox())!;
  const r = (await sidebar.boundingBox())!;
  expect(w.x).toBeGreaterThanOrEqual(r.x);
  expect(w.x + w.width).toBeLessThanOrEqual(r.x + r.width);
  await expect(sidebar.getByRole("link", { name: "Library" })).toBeVisible();

  await page.reload();
  await settle(page);
  await expect(page.locator("nav.sidebar")).toHaveClass(/is-collapsed/);
  await page.locator("nav.sidebar").getByRole("button", { name: "Show menu" }).click();
  await expect(page.locator("nav.sidebar")).not.toHaveClass(/is-collapsed/);
});

test("every screen has one main landmark and a level-one heading", async ({ page }) => {
  for (const path of ["/", "/jobs", "/review", "/library", ...SETTINGS_ROUTES]) {
    await page.goto(path);
    await settle(page);
    await expect(page.locator("main")).toHaveCount(1);
    await expect(page.locator("h1")).toHaveCount(1);
  }
});

// A page change is an instant swap with no View Transition (docs/CONTRACTS.md §20.16): nothing ever covers the page
// for a moment and swallows taps, and the window never blinks. e2e/page-still.spec.ts checks the stillness itself.
test("a page change never starts a View Transition", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __vtCalls: number };
    w.__vtCalls = 0;
    const doc = Document.prototype as unknown as { startViewTransition?: (...a: unknown[]) => unknown };
    const orig = doc.startViewTransition;
    if (orig)
      doc.startViewTransition = function (this: Document, ...a: unknown[]) {
        w.__vtCalls++;
        return orig.apply(this, a);
      };
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/jobs");
  await settle(page);
  for (const key of ["library", "review", "settings", "home"]) {
    await page.locator(`nav.sidebar .sidebar__item[data-help="nav-${key}"]`).click();
    // Right after the tap the page under the finger is the page itself, never a captured picture of it.
    expect(await page.evaluate(() => document.elementFromPoint(640, 450)?.tagName)).not.toBe("HTML");
  }
  await page.goBack();
  expect(await page.evaluate(() => (window as unknown as { __vtCalls: number }).__vtCalls)).toBe(0);
});

import { expect, test, type Browser, type Page } from "@playwright/test";
import { findOverflow, settle } from "./helpers.ts";

// The Statistics page (docs/CONTRACTS.md §117): it opens from the menu, shows its tiles and its views-per-day chart, the
// period switch changes the numbers, a new account gets empty states, a failed load gets Try again, and at phone and
// desktop widths nothing scrolls sideways, every target is 44 px and the cursor stays the plain arrow.

const NOW = "2026-12-21T12:00:00Z";
const VIEWPORTS: { w: number; h: number; touch: boolean }[] = [
  { w: 320, h: 568, touch: true },
  { w: 390, h: 844, touch: true },
  { w: 768, h: 1024, touch: true },
  { w: 1280, h: 800, touch: false },
  { w: 1920, h: 1080, touch: false },
  { w: 380, h: 600, touch: false },
];

/** The page's own content (the app's <main>), never the menu or the tab bar. */
const PAGE = "main#main";

async function open(page: Page, scenario = "owner") {
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto("/");
  await page.evaluate(
    (n) => sessionStorage.setItem("cf-mock-kpis", n),
    scenario,
  );
  await page.goto("/stats");
  await settle(page);
  await expect(
    page.locator(PAGE).getByRole("heading", { level: 1, name: "Statistics" }),
  ).toBeVisible();
}

async function context(
  browser: Browser,
  v: { w: number; h: number; touch: boolean },
) {
  return browser.newContext({
    viewport: { width: v.w, height: v.h },
    hasTouch: v.touch,
    isMobile: v.touch && v.w < 768,
    reducedMotion: "reduce",
  });
}

const label = (v: { w: number; h: number; touch: boolean }) =>
  `${v.w}x${v.h}${v.touch ? " touch" : ""}`;

test("opens from the menu with its tiles and its chart, and the tab says Statistics", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto("/");
  await page.evaluate(() => sessionStorage.setItem("cf-mock-kpis", "owner"));
  await page.goto("/");
  await settle(page);
  const link = page
    .locator("nav")
    .getByRole("link", { name: "Statistics", exact: true })
    .first();
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/stats$/);
  await settle(page);
  await expect(link).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveTitle(/^Statistics · /);
  const main = page.locator(PAGE);
  await expect(
    main.getByRole("heading", { level: 1, name: "Statistics" }),
  ).toBeVisible();
  // Numbers in the tiles, and a drawn chart.
  await expect(main.locator("[data-kpi]")).toHaveCount(9);
  await expect(main.locator('[data-kpi="views"]')).toContainText(/\d/);
  await expect(main.locator(".sx-chart__plot svg .sx-chart__line")).toBeVisible();
  // §122: the estimate, with its own title, and its sources folded away until asked for.
  const monetized = main.locator(".sx-if");
  await expect(monetized.getByRole("heading", { name: "If you were monetized" })).toBeVisible();
  await expect(monetized.locator(".sx-if__row")).toHaveCount(5);
  await monetized.getByText("How we work it out").click();
  await expect(monetized.getByRole("link", { name: /support\.google\.com/ })).toHaveAttribute("target", "_blank");
  await expect(monetized.getByRole("link", { name: "Money you really earned is on Money" })).toBeVisible();
  // Never the ads word on screen (§117: "per 1,000 views").
  expect(await main.innerText()).not.toMatch(/\bCPM\b/);
});

test("Set ads price opens the editor, and saving it shows the price", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, "bare");
  const main = page.locator(PAGE);
  await main.locator('[data-kpi="cost"]').getByRole("button", { name: "Set ads price" }).click();
  const price = main.getByRole("textbox", { name: "Ads price per 1,000 views" });
  await expect(price).toBeFocused();
  await price.fill("9");
  await main.getByRole("form", { name: "Prices" }).getByRole("button", { name: "Save" }).click();
  await expect(main.locator('[data-kpi="cost"]')).toContainText("Ads cost $9.00");
});

test("audiences: name them in the editor and the table shows", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "bare");
  const main = page.locator(PAGE);
  await main.getByRole("button", { name: "Add audiences" }).click();
  const sheet = page.getByRole("dialog", { name: "Who watches each creator?" });
  await sheet.getByRole("combobox", { name: "Big Streamer" }).fill("Gamers");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(main.getByRole("table", { name: "Audiences" })).toContainText("Gamers");
  expect((await findOverflow(page)).page).toBeLessThanOrEqual(390);
});

test("the printed handout is the page alone, with every word", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  const main = page.locator(PAGE);
  await expect(page.getByRole("navigation").first()).toBeHidden();
  await expect(main.getByRole("button", { name: "Save PDF" })).toBeHidden();
  await expect(main.getByRole("radiogroup", { name: "Period" })).toBeHidden();
  await expect(main.getByText("Those same views, divided by 1,000, times the ads price you set.")).toBeVisible();
  await expect(main.getByText(/^Last 28 days, /).filter({ visible: true })).toBeVisible();
  await expect(main.locator(".sx-if")).toBeHidden();
});

test("the period switch changes the period and keeps one choice lit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  const main = page.locator(PAGE);
  const group = main.getByRole("radiogroup").first();
  await expect(group).toBeVisible();
  const seven = group.getByRole("radio", { name: /7/ });
  const ninety = group.getByRole("radio", { name: /90/ });
  await seven.check();
  await expect(seven).toBeChecked();
  await expect(group.locator(".segmented__opt.is-on")).toHaveCount(1);
  await ninety.check();
  await expect(ninety).toBeChecked();
  await expect(seven).not.toBeChecked();
  await expect(
    main.getByRole("heading", { level: 1, name: "Statistics" }),
  ).toBeVisible();
});

test("a new account: empty states instead of numbers, never an error", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "start");
  const main = page.locator(PAGE);
  await expect(main.locator(".empty").first()).toBeVisible();
  await expect(main.getByRole("alert")).toHaveCount(0);
  expect((await findOverflow(page)).page).toBeLessThanOrEqual(390);
});

test("a failed load says so with Try again, and Try again brings the page back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto("/");
  await page.evaluate(() => sessionStorage.setItem("cf-mock-kpis", "error"));
  await page.goto("/stats");
  await settle(page);
  const main = page.locator(PAGE);
  const alert = main.getByRole("alert").first();
  await expect(alert).toBeVisible();
  const retry = alert.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem("cf-mock-kpis", "owner"));
  await retry.click();
  await expect(main.getByRole("alert")).toHaveCount(0);
  await expect(main.getByRole("radiogroup").first()).toBeVisible();
});

test("a phone finds Statistics in More", async ({ browser }) => {
  const ctx = await context(browser, { w: 390, h: 844, touch: true });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto("/");
  await settle(page);
  const bar = page.locator("nav.tabbar");
  await bar.getByRole("button", { name: /^More/ }).click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet.getByRole("link", { name: "Statistics" })).toBeVisible();
  // The menu stays on the screen.
  const box = (await sheet.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  await sheet.getByRole("link", { name: "Statistics" }).click();
  await expect(page).toHaveURL(/\/stats$/);
  await expect(bar.getByRole("button", { name: /^More/ })).toHaveClass(
    /is-active/,
  );
  await ctx.close();
});

test("on a phone the what-if stays smaller than the real views", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 874 });
  await open(page);
  const size = (s: string) => page.locator(`${PAGE} ${s}`).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(await size(".sx-hero .count-stat__fig")).toBeGreaterThan(await size(".sx-if__total"));
});

test("beside the setup pill the title stays on one line and the focused choice shows its ring", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await open(page);
  const main = page.locator(PAGE);
  const h1 = await main.getByRole("heading", { level: 1 }).boundingBox();
  expect(h1!.height).toBeLessThan(60);
  const chosen = main.getByRole("radiogroup", { name: "Period" }).getByRole("radio", { checked: true });
  await chosen.focus();
  await page.keyboard.press("ArrowRight");
  const ring = await main.locator(".sx-period .segmented__opt:has(input:focus-visible)").evaluate((el) => getComputedStyle(el).boxShadow);
  expect(ring).not.toBe("none");
});

for (const v of VIEWPORTS) {
  test(`fits, big targets, arrow cursor: ${label(v)}`, async ({ browser }) => {
    test.setTimeout(90_000);
    const ctx = await context(browser, v);
    const page = await ctx.newPage();
    await open(page);
    await page.locator(`${PAGE} .sx-if__fold summary`).click();
    const over = await findOverflow(page);
    expect(
      over.page,
      `${label(v)}: sideways scroll ${JSON.stringify(over.items.slice(0, 3))}`,
    ).toBeLessThanOrEqual(over.viewport);
    const small = await page.evaluate(
      (root) =>
        [
          ...document.querySelectorAll<HTMLElement>(
            `${root} a, ${root} button, ${root} .segmented__opt, ${root} summary, ${root} [tabindex='0']`,
          ),
        ]
          .filter((el) => el.offsetParent !== null && !el.closest("[hidden]"))
          .map((el) => ({ el, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.width > 0 && (r.width < 43.5 || r.height < 43.5))
          .map(
            ({ el, r }) =>
              `${el.className || el.tagName} ${Math.round(r.width)}x${Math.round(r.height)}`,
          ),
      PAGE,
    );
    expect(small, `${label(v)}: targets under 44 px`).toEqual([]);
    const cursors = await page.evaluate(
      (root) =>
        [
          ...document.querySelectorAll(
            `${root} a, ${root} button, ${root} label, ${root} summary, ${root} [tabindex]`,
          ),
        ]
          .map((el) => getComputedStyle(el).cursor)
          .filter((c) => c !== "default"),
      PAGE,
    );
    expect(cursors, `${label(v)}: cursor changed`).toEqual([]);
    await ctx.close();
  });
}

// "Your users" (§126): the owner's sub page of Statistics.
for (const v of VIEWPORTS.filter((x) => x.w === 320 || x.w === 1280)) {
  test(`Your users opens from Statistics and fits: ${label(v)}`, async ({ browser }) => {
    const ctx = await context(browser, v);
    const page = await ctx.newPage();
    await open(page);
    const main = page.locator(PAGE);
    await main.getByRole("link", { name: "Your users" }).click();
    await expect(page).toHaveURL(/\/stats\/people$/);
    await expect(main.getByRole("heading", { level: 1, name: "Your users" })).toBeVisible();
    await expect(main.locator('[data-users="quick"]')).toContainText("Posted within 7 days");
    const over = await findOverflow(page);
    expect(over.page, `${label(v)}: sideways scroll ${JSON.stringify(over.items.slice(0, 3))}`).toBeLessThanOrEqual(over.viewport);
    expect((await main.getByRole("link", { name: "Statistics" }).boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await main.getByRole("link", { name: "Statistics" }).click();
    await expect(page).toHaveURL(/\/stats$/);
    await ctx.close();
  });
}

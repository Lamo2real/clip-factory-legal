import { expect, test } from "@playwright/test";
import { settle } from "./helpers.ts";

// The light look (CONTRACTS §115, ADR-181) took the lens out of Clip Factory: its cards are flat white, with no copy of
// the backdrop drawn inside them (no `.lg-mirror` canvas, no `data-lens`), no adaptive ink, and the only blur anywhere is
// the one on the bars the page scrolls under (the sidebar and tab bar of both apps, the setup pill's bar, the Live chip,
// sheets, toasts, the Ask panel, dropdowns, the update bar). Run in WebKit too (playwright.config.ts), where the old lens used to differ.

test.use({ reducedMotion: "reduce" });

/** What may blur: the bars the page scrolls under, as one selector matched against the element or its ancestors. */
const BARS = ".sidebar, .tabbar, .live-dot, .ws-switch-host, .update-bar, .sheet, .toast, .help-panel, .dropdown__list, .select-bar, .topbar, .ws-menu, .setup-todo-bar, .st-rail, .st-tabbar";

/** Every computed filter and backdrop-filter that blurs outside the bars (the living backdrop's own glows excepted). */
const blursOutsideBars = (bars: string) =>
  Array.from(document.querySelectorAll<HTMLElement>("body *"))
    .filter((el) => !el.closest(".backdrop") && !el.closest(bars))
    .flatMap((el) =>
      [null, "::before", "::after"].flatMap((pseudo) => {
        const cs = getComputedStyle(el, pseudo);
        const f = [cs.filter, cs.backdropFilter || cs.getPropertyValue("-webkit-backdrop-filter")].join(" ");
        return /blur\(/.test(f) ? [`${el.className}${pseudo ?? ""}: ${f}`] : [];
      }),
    );

/** Every element that carries an ink or well mark (adaptive ink is gone: none may). */
const inked = () => [
  ...Array.from(document.querySelectorAll<HTMLElement>("[data-ink], [data-well]")).map((el) => `${el.className}: data-ink=${el.dataset.ink ?? ""}`),
  ...(document.documentElement.hasAttribute("data-ws-ink") ? ["html[data-ws-ink]"] : []),
];

/** Copies of the backdrop drawn inside a pane (the old lens), which Clip Factory no longer has. */
const lensCopies = () => document.querySelectorAll(".lg-mirrored, .lg-mirror, .lg-mirror > canvas").length;

for (const path of ["/", "/review", "/stories"])
  test(`${path}: nothing blurs but the bars, and no pane draws a copy of the backdrop`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    await settle(page);
    expect(await page.evaluate(blursOutsideBars, BARS), "no blur outside the bars").toEqual([]);
    if (path !== "/stories") expect(await page.evaluate(lensCopies), "no lens copy in Clip Factory").toBe(0);
  });

test("/library: every card is the same flat white, and no word is inked", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/library");
  await settle(page);
  const cards = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>(".glass:not(.tabbar):not(.sidebar):not(.update-bar):not(.sheet):not(.toast):not(.help-panel):not(.dropdown__list):not(.live-dot):not(.setup-todo-bar__glass)")).map((el) => {
      const cs = getComputedStyle(el);
      return { name: el.className.split(" ")[0], filter: cs.backdropFilter || cs.getPropertyValue("-webkit-backdrop-filter") };
    }),
  );
  expect(cards.length, "cards on the page").toBeGreaterThan(2);
  expect(cards.filter((c) => c.filter && c.filter !== "none").map((c) => `${c.name}: ${c.filter}`), "no card filters what is under it").toEqual([]);
  expect(await page.evaluate(inked), "no adaptive ink").toEqual([]);
  expect(await page.evaluate(lensCopies), "no lens copy").toBe(0);
});

// Back from the other app Clip Factory is the same flat page again: no copy drawn, no word inked.
test("/library: after a trip to Clips Funded and back, still no lens copy and no word inked", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/library");
  await settle(page);
  await page.getByRole("link", { name: "Clips Funded" }).first().click();
  await expect(page).toHaveURL(/\/stories/);
  await page.waitForTimeout(1500);
  await page.getByRole("link", { name: "Clip Factory" }).first().click();
  await expect(page).toHaveURL(/\/library/);
  await page.waitForTimeout(800);
  expect(await page.evaluate(lensCopies), "no lens copy after the trip").toBe(0);
  expect(await page.evaluate(inked), "no adaptive ink after the trip").toEqual([]);
  const sidebar = await page.evaluate(() => {
    const a = document.querySelector<HTMLElement>(".sidebar a");
    return a ? getComputedStyle(a).color : "";
  });
  expect(sidebar, "the sidebar's words are the ink").toMatch(/^rgb\(\s*(\d|[1-4]\d)\b/);
});

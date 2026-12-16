import { expect, test, type Page } from "@playwright/test";
import { asMacWindow } from "./desktopWindow.ts";
import { settle } from "./helpers.ts";

// Big numbers stay on one line and inside their card. The owner (2026-12-02), on Home in the Mac app about 1000 px
// wide: "make the 200.8K number be on one line instead of the K being under". The number keeps white-space: nowrap
// and shrinks to fit its card (lib/fitLine.ts) at any length, in Clip Factory's and Clips Funded's faces.

const SIZES = [
  { name: "the owner's Mac window", width: 1000, height: 760 },
  { name: "a phone", width: 375, height: 812 },
];
/** Short and long totals; each is written into the number, which fits itself again when its words change. */
const LENGTHS = ["9.9K", "200.8K", "1.2M", "12.3M", "$12,345.67"];

interface Fit {
  text: string;
  lines: number;
  over: number;
}

/** Each matching number: how many lines its words take and how many px it reaches past its card's inner edge. */
async function measure(page: Page, number: string, card: string): Promise<Fit[]> {
  return page.evaluate(
    ([number, card]) =>
      Array.from(document.querySelectorAll<HTMLElement>(number))
        .filter((el) => el.getClientRects().length)
        .map((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          // Lines: a rect that starts below the line so far starts a new one (a small unit beside a big numeral sits
          // on the same line, inside its height).
          const rects = Array.from(range.getClientRects())
            .filter((r) => r.width > 0.5 && r.height > 0.5)
            .sort((a, b) => a.top - b.top);
          let lines = rects.length ? 1 : 0;
          let bottom = rects[0]?.bottom ?? 0;
          for (const r of rects.slice(1)) {
            if (r.top >= bottom - 2) {
              lines += 1;
              bottom = r.bottom;
            } else bottom = Math.max(bottom, r.bottom);
          }
          const box = (el.closest(card) ?? el.parentElement!) as HTMLElement;
          const b = box.getBoundingClientRect();
          const s = getComputedStyle(box);
          const right = b.right - parseFloat(s.paddingRight) - parseFloat(s.borderRightWidth);
          const left = b.left + parseFloat(s.paddingLeft) + parseFloat(s.borderLeftWidth);
          const drawn = range.getBoundingClientRect();
          return { text: (el.textContent ?? "").trim(), lines, over: Math.max(drawn.right - right, left - drawn.left) };
        }),
    [number, card] as const,
  );
}

/** Writes `text` into each number (its Roll, or the element itself) and lets it fit again. */
async function write(page: Page, number: string, text: string) {
  await page.evaluate(
    ([number, text]) => {
      for (const el of document.querySelectorAll<HTMLElement>(number)) {
        const target = el.querySelector<HTMLElement>(".roll") ?? el.querySelector<HTMLElement>(".st-stat__num") ?? el;
        target.textContent = text;
      }
    },
    [number, text] as const,
  );
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

async function check(page: Page, number: string, card: string, where: string) {
  await expect(page.locator(number).first()).toBeVisible();
  for (const text of [null, ...LENGTHS]) {
    if (text) await write(page, number, text);
    for (const fit of await measure(page, number, card)) {
      expect(fit.lines, `${where}: "${fit.text}" on one line`).toBe(1);
      expect(fit.over, `${where}: "${fit.text}" inside its card`).toBeLessThanOrEqual(1);
    }
  }
}

for (const size of SIZES) {
  test.describe(`at ${size.name} (${size.width} px)`, () => {
    test.beforeEach(async ({ page }) => {
      await asMacWindow(page);
      await page.setViewportSize({ width: size.width, height: size.height });
    });

    test("Home's views total", async ({ page }) => {
      await page.goto("/");
      await settle(page);
      await check(page, ".stat__value", ".stat", "Home");
    });

    test("Library's views total", async ({ page }) => {
      await page.goto("/library");
      await settle(page);
      await check(page, ".stat__value", ".stat", "Library");
    });

    test("Money's totals", async ({ page }) => {
      await page.goto("/");
      await page.evaluate(() => sessionStorage.setItem("cf-mock-money", JSON.stringify({ scenario: "dash_many", country: "US", seen: [] })));
      await page.goto("/money");
      await settle(page);
      await page.locator(".dash-kpi").first().waitFor();
      await check(page, ".dash-num", ".dash-kpi", "Money");
    });

    test("Clips Funded's dashboard figures", async ({ page }) => {
      await page.addInitScript(() => {
        localStorage.setItem("cf.storiesPreview", "1");
        localStorage.setItem("cf.stories.prefs", JSON.stringify({ setupShown: ["stories"] }));
      });
      await page.goto("/stories");
      await page.locator(".stories-app[data-ws]").waitFor({ timeout: 15_000 });
      await page.waitForFunction(() => !document.querySelector(".st-loading, .boot"), undefined, { timeout: 15_000 });
      await page.evaluate(() => document.fonts.ready);
      await check(page, ".st-stat:not(.st-ref-big) > .st-stat__value", ".st-stat", "Clips Funded");
      // §101 S14: the four counts are CountStats in their tiles (views wide, three compact): each figure on one line too.
      await check(page, ".st-dash-stat .st-reel-stat__fig", ".st-dash-stat", "Clips Funded's counts");
    });
  });
}

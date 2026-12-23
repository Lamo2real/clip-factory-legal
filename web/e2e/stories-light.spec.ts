import { expect, test, type Page } from "@playwright/test";
import { asMacWindow } from "./desktopWindow.ts";

// The logic of light in Clips Funded (the owner, 22 Nov: "the top layer is always brighter than the bottom") in the
// light look (CONTRACTS §115, which replaced the one grey glass of §63 G14): on real pages, the surfaces are read from
// the page as the browser computed them (every background layer) and laid over what lies under them. A card, the rail,
// the bar and a sheet are white enough for dark words and never darker than the page; a card inside a card draws no
// grey box; a control on a card stays light; a sheet is at least as white as a card. Over a picture or the desktop also
// over black, white and mid grey. In every look: the default light page, a picture, See-through Clear and Frosted in
// the desktop app, and solid glass (reduced transparency). test/storiesLightLook.test.ts holds the values themselves.

type Rgb = [number, number, number];
type Layer = { top: [number, number, number, number]; bottom: [number, number, number, number] };
/** `dim` and `parentDim`: the brightness() of the surface's own backdrop-filter and of its parent's (1 for none). */
type Surface = { level: number; what: string; layers: Layer[]; parent: Layer[] | null; rim: number | null; dim: number; parentDim: number };

/** The light page's own colour, the ink on the cards, and the two ends a picture or a desktop can be. */
const PAGE: Rgb = [234, 236, 240];
const INK: Rgb = [21, 22, 27];
const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];
const GREY: Rgb = [128, 128, 128];

const LOOKS: { name: string; more: Record<string, string>; picture?: boolean; desktop?: boolean }[] = [
  { name: "the light page", more: {} },
  { name: "a picture", more: { "look.mode": "picture" }, picture: true },
  { name: "See-through, Clear", more: { "look.mode": "see-through", "look.strength": "clear" }, desktop: true },
  { name: "See-through, Frosted", more: { "look.mode": "see-through", "look.strength": "frosted" }, desktop: true },
  { name: "solid glass (reduced transparency)", more: { "look.glass": "solid" } },
];

async function open(page: Page, path: string, look: (typeof LOOKS)[number], width: number) {
  await page.setViewportSize({ width, height: width < 768 ? 812 : 900 });
  await page.goto(path);
  await page.locator(".stories-app[data-ws]").waitFor({ timeout: 15_000 });
  await page.waitForFunction(() => !document.querySelector(".st-loading, .boot"), undefined, { timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  if (look.desktop) expect(await page.locator(".stories-app").getAttribute("data-look")).toBe("window");
  if (look.picture) expect(await page.locator(".stories-app").getAttribute("data-look")).toBe("picture");
}

/** One surface per level on this page, as the browser computed it. */
async function surfaces(page: Page): Promise<Surface[]> {
  return page.evaluate(() => {
    const COLOUR = /rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\s*\)/g;
    const shown = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 8 && r.height > 8 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(e).visibility !== "hidden";
    };
    // The layers of a background, the bottom one last: a colour, or a linear gradient's first (top) and last stop.
    const layersOf = (el: Element) => {
      const cs = getComputedStyle(el);
      const out: { top: number[]; bottom: number[] }[] = [];
      const parts: string[] = [];
      let depth = 0;
      let cur = "";
      for (const ch of cs.backgroundImage) {
        if (ch === "(") depth++;
        if (ch === ")") depth--;
        if (ch === "," && depth === 0) {
          parts.push(cur.trim());
          cur = "";
        } else cur += ch;
      }
      if (cur.trim()) parts.push(cur.trim());
      for (const p of parts) {
        if (!p.startsWith("linear-gradient(")) continue;
        const cols = [...p.matchAll(COLOUR)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]);
        if (cols.length) out.push({ top: cols[0]!, bottom: cols[cols.length - 1]! });
      }
      const bg = [...cs.backgroundColor.matchAll(COLOUR)][0];
      if (bg) {
        const c = [Number(bg[1]), Number(bg[2]), Number(bg[3]), bg[4] === undefined ? 1 : Number(bg[4])];
        out.push({ top: c, bottom: c });
      }
      return out;
    };
    // The bright top rim: a light inset shadow straight down, thin (x 0, y 1-4 px, blur at most 4 px, spread ≤ 0), its
    // alpha.
    const rimOf = (el: Element) => {
      const sh = getComputedStyle(el).boxShadow;
      for (const m of sh.matchAll(/rgba?\(([^)]*)\)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+(-?[\d.]+)px(?:\s+(-?[\d.]+)px)?\s+inset/g)) {
        const [r, g, b, a = "1"] = m[1]!.split(",").map((s) => s.trim());
        const [x, y, blur, spread = "0"] = [m[2], m[3], m[4], m[5]].map((v) => v ?? "0");
        if (Number(x) === 0 && Number(y) > 0 && Number(y) <= 4 && Number(blur) <= 4 && Number(spread) <= 0 && Number(r) > 200 && Number(g) > 200 && Number(b) > 200) return Number(a);
      }
      return null;
    };
    // How far its own backdrop-filter dims what it sees (brightness(); 1 when it has none).
    const dimOf = (el: Element) => {
      const m = /brightness\(([\d.]+)(%?)\)/.exec(getComputedStyle(el).backdropFilter || "");
      return m ? Number(m[1]) / (m[2] ? 100 : 1) : 1;
    };
    // (one of the top level of glass where there is one: glass inside glass has no filter of its own and is painted over
    // its parent, so read bare it would be neither what is drawn nor its level)
    const onTop = (e: Element) => !e.parentElement?.closest(".st-glass, .st-plate");
    const pick = (sel: string) => {
      const all = Array.from(document.querySelectorAll(sel)).filter(shown);
      return all.find(onTop) ?? all[0] ?? null;
    };
    const out: { level: number; what: string; layers: unknown; parent: unknown; rim: number | null; dim: number; parentDim: number }[] = [];
    const add = (level: number, what: string, sel: string, parentSel?: string) => {
      const el = pick(sel);
      if (!el) return;
      const parent = parentSel ? el.closest(parentSel) : null;
      out.push({ level, what, layers: layersOf(el), parent: parent ? layersOf(parent) : null, rim: rimOf(el), dim: dimOf(el), parentDim: parent ? dimOf(parent) : 1 });
    };
    const PLAIN = ":not(.st-glass--hero):not(.st-glass--bar):not(.st-glass--float):not(.st-glass--control):not(.st-glass--tinted):not(.st-rail):not(.st-empty)";
    add(2, "the rail", ".st-rail");
    if (document.querySelector('.stories-app:is([data-look="window"], [data-look="picture"])')) add(1, "a plate", ".st-plate");
    add(2, "a card", `.st-glass${PLAIN}`);
    add(2, "a hero", ".st-glass--hero:not(.st-glass--float)");
    add(2, "the tab bar", ".st-tabbar");
    add(2, "a tinted tile", ".st-glass--tinted");
    add(
      4,
      "a control on a card",
      `.st-glass${PLAIN} :is(.st-btn:not(.st-btn--main):not(.st-btn--quiet):not(.st-btn--coral):not(.st-btn--cream), .st-pill:not(.is-on), .st-round-btn:not(.st-round-btn--cream):not(.st-round-btn--accent):not(.is-on), .st-glass--control)`,
      `.st-glass${PLAIN}`,
    );
    add(5, "a sheet", ".st-glass--float");
    // A card inside a card (glass.css .st-glass .st-glass, one level up): no screen draws one yet, so one is put inside
    // a plain card of the page for the measure (as a screen would nest it), read with its card as its parent (it is
    // painted over its card, never over the bare backdrop), and taken away again.
    const card = Array.from(document.querySelectorAll(`.st-glass${PLAIN}`)).find((e) => shown(e) && !e.parentElement?.closest(".st-glass"));
    if (card) {
      const nested = document.createElement("div");
      nested.className = "st-glass";
      nested.style.cssText = "height: 48px; margin: 8px";
      card.append(nested);
      out.push({ level: 3, what: "a card inside a card", layers: layersOf(nested), parent: layersOf(card), rim: rimOf(nested), dim: dimOf(nested), parentDim: dimOf(card) });
      nested.remove();
    }
    return out as Surface[];
  });
}

const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = ([r, g, b]: Rgb) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
/** The layers (the bottom one last) over `under`, at the top or the bottom of the surface. */
function over(layers: Layer[], under: Rgb, at: "top" | "bottom"): Rgb {
  let c: Rgb = [...under];
  for (const l of [...layers].reverse()) {
    const [r, g, b, a] = l[at];
    c = [r * a + c[0] * (1 - a), g * a + c[1] * (1 - a), b * a + c[2] * (1 - a)];
  }
  return c;
}
/** `under` through a backdrop-filter's brightness(). */
const dimmed = (under: Rgb, k: number): Rgb => [under[0] * k, under[1] * k, under[2] * k];
/** What a surface's parent shows over `under` (its own filter dims the backdrop first). */
const parentSeen = (s: Surface, under: Rgb, at: "top" | "bottom") => over(s.parent!, dimmed(under, s.parentDim), at);
/** What this surface shows over `under`: its filter's dim, then its layers; a control or a card inside a card over the
 *  card it sits on (the card's filter has dimmed the backdrop under both). */
const seen = (s: Surface, under: Rgb, at: "top" | "bottom") => (s.parent ? over(s.layers, dimmed(parentSeen(s, under, at), s.dim), at) : over(s.layers, dimmed(under, s.dim), at));

test.describe("the logic of light in the light look: white panes, no grey box in a card, a sheet at least as white", () => {
  for (const look of LOOKS)
    test(look.name, async ({ page }) => {
      if (look.desktop) await asMacWindow(page);
      await page.addInitScript(
        ({ more, picture }) => {
          localStorage.setItem("cf.storiesPreview", "1");
          localStorage.setItem("cf.stories.prefs", JSON.stringify({ setupShown: ["e2e"], more }));
          if (picture) {
            const c = document.createElement("canvas");
            c.width = 64;
            c.height = 40;
            const x = c.getContext("2d")!;
            const g = x.createLinearGradient(0, 0, 64, 40);
            g.addColorStop(0, "#f4d9b0");
            g.addColorStop(0.5, "#5a7fa8");
            g.addColorStop(1, "#ffffff");
            x.fillStyle = g;
            x.fillRect(0, 0, 64, 40);
            localStorage.setItem("cf.stories.picture", c.toDataURL("image/png"));
          }
        },
        { more: look.more, picture: !!look.picture },
      );
      const found: Surface[] = [];
      for (const [path, width] of [
        ["/stories", 1440],
        ["/stories/settings", 1440],
        ["/stories/library", 1440],
        ["/stories", 375],
      ] as const) {
        await open(page, path, look, width);
        found.push(...(await surfaces(page)).map((s) => ({ ...s, what: `${s.what} (${path} at ${width})` })));
        if (width < 768) {
          await page.locator('.st-tabbar__item[aria-label="More pages"]').click();
          await page.locator(".st-more__sheet").waitFor();
          await page.waitForTimeout(500);
          found.push(...(await surfaces(page)).filter((s) => s.level === 5).map((s) => ({ ...s, what: `${s.what} (the More sheet at ${width})` })));
        }
      }
      // Every level is there: the panes (2), a card in a card (3), a control (4), a sheet (5), and a plate (1) over a
      // picture or the desktop.
      const levels = [...new Set(found.map((s) => s.level))].sort();
      expect(levels, found.map((s) => s.what).join(", ")).toEqual(look.picture || look.desktop ? [1, 2, 3, 4, 5] : [2, 3, 4, 5]);

      const problems: string[] = [];
      const card = found.find((s) => s.level === 2 && s.what.startsWith("a card"))!;
      const unders = look.picture || look.desktop ? ([["the page", PAGE], ["black", BLACK], ["white", WHITE], ["mid grey", GREY]] as const) : ([["the page", PAGE]] as const);
      const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      for (const [name, under] of unders)
        for (const at of ["top", "bottom"] as const) {
          const cardL = lum(seen(card, under, at));
          for (const s of found) {
            const here = lum(seen(s, under, at));
            // Dark words read on every surface, over whatever lies under it.
            if (contrast(here, lum(INK)) < 4.5) problems.push(`over ${name}, at the ${at}: dark words on ${s.what} read ${contrast(here, lum(INK)).toFixed(2)}:1`);
            // On the light page no pane, card or sheet is darker than the page (the top layer is the brightest).
            if (name === "the page" && s.level !== 4 && here < lum(PAGE) - 0.002) problems.push(`at the ${at}: ${s.what} (${here.toFixed(4)}) is darker than the page`);
            // One level of card: a card inside a card draws no grey box.
            if (s.level === 3 && here < lum(parentSeen(s, under, at)) - 0.002) problems.push(`over ${name}, at the ${at}: ${s.what} (${here.toFixed(4)}) is a grey box on its card`);
            // A sheet is at least as white as a card (the page's words never read through a question).
            if (s.level === 5 && here < cardL - 0.02) problems.push(`over ${name}, at the ${at}: ${s.what} (${here.toFixed(4)}) is darker than a card (${cardL.toFixed(4)})`);
          }
        }
      expect(problems, problems.join("\n")).toEqual([]);
    });
});

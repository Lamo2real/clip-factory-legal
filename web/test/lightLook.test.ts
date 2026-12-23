// The light look (CONTRACTS §115, ADR-181, the owner's recording of 18 Dec 2026): its own rules, so the dark system's
// tests (background, glassInk, designTokens ... which read the sheets through test/lightSplit.ts) keep guarding what
// they guarded, and the light look is held to the same kinds of thing here: words reach AA, edges are hairlines, no
// cursor, one blur on the bars, the tab bar's numbers, the page change's timing.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AA, contrast, hexToRgb, type Rgb } from "../src/lib/background.ts";
import { PAGE_IN_BODY_DELAY_MS, PAGE_IN_EASE, PAGE_IN_ID, PAGE_IN_MS, PAGE_IN_TITLE_MS, playPageIn } from "../src/lib/pageIn.ts";
import { LENS_ON } from "../src/app/useLiquidGlass.ts";

const SRC = join(import.meta.dirname, "..", "src");
const styles = (f: string) => readFileSync(join(SRC, "styles", f), "utf8");
const light = styles("light.css");
const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "");
const tok = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(light)![1]!;
const mix = (fg: Rgb, a: number, bg: Rgb): Rgb => [0, 1, 2].map((i) => Math.round(fg[i]! * a + bg[i]! * (1 - a))) as unknown as Rgb;
const WHITE = hexToRgb("#ffffff");

describe("the light look's words reach AA", () => {
  // The lightest and darkest of the page's soft glows, the card's white over each, and the plain white.
  const page = ["--page-base", "--page-peach", "--page-lav", "--page-mint", "--page-lilac"].map((t) => hexToRgb(tok(t)));
  const cards = [...page.map((p) => mix(WHITE, 0.78, p)), WHITE];
  const ink = hexToRgb(tok("--lt-ink"));
  const grey = hexToRgb(tok("--lt-grey"));
  it("ink and helper grey on the page and on every card", () => {
    for (const bg of [...page, ...cards]) {
      expect(contrast(ink, bg)).toBeGreaterThanOrEqual(AA);
      expect(contrast(grey, bg)).toBeGreaterThanOrEqual(AA);
    }
  });
  it("the accent, the Default chip, ok and bad words", () => {
    expect(contrast(hexToRgb(tok("--accent")), WHITE)).toBeGreaterThanOrEqual(AA);
    expect(contrast(hexToRgb(tok("--accent-chip-ink")), hexToRgb(tok("--accent-chip")))).toBeGreaterThanOrEqual(AA);
    expect(contrast(ink, hexToRgb(tok("--accent-tint")))).toBeGreaterThanOrEqual(AA);
    expect(contrast(grey, hexToRgb(tok("--accent-tint")))).toBeGreaterThanOrEqual(AA);
    for (const t of ["--ok", "--bad"]) expect(contrast(hexToRgb(tok(t)), WHITE)).toBeGreaterThanOrEqual(AA);
  });
  it("white on the black pill; the grey off pill is disabled (exempt) but still a plain white label", () => {
    expect(contrast(WHITE, hexToRgb(tok("--btn-black")))).toBeGreaterThanOrEqual(AA);
    expect(contrast(WHITE, hexToRgb(tok("--btn-black-hover")))).toBeGreaterThanOrEqual(AA);
    expect(strip(light)).toMatch(/\.btn\[aria-disabled="true"\]:not\(\.is-loading\),[\s\S]*?background: var\(--btn-off\);/);
  });
});

describe("the light look's shapes", () => {
  const css = strip(light);
  it("never sets a cursor (the cursor is always the arrow)", () => {
    expect(css).not.toMatch(/cursor\s*:/);
  });
  it("every drawn edge is a hairline (1 px), the radio's ring 2 px", () => {
    const widths = [...css.matchAll(/\bborder(?:-top|-bottom|-left|-right)?:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
    expect(widths.length).toBeGreaterThan(5);
    expect(widths.filter((w) => w > 2)).toEqual([]);
    // (a keyboard focus ring is the one thicker line, and only on :focus-visible)
    const notFocus = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel]) => !/focus-visible/.test(sel!)).map(([, , body]) => body!).join("\n");
    expect([...notFocus.matchAll(/inset 0 0 0 (\d+)px/g)].map((m) => Number(m[1])).filter((w) => w > 1)).toEqual([]);
  });
  it("one blur, on the bars and floating layers only: cards draw no backdrop-filter", () => {
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const blurred = rules.filter(([, , body]) => /backdrop-filter:\s*blur/.test(body!)).map(([, sel]) => sel!.replace(/\s+/g, " ").trim());
    for (const sel of blurred) expect(sel, sel).toMatch(/tabbar|sidebar|help-launcher|sheet|toast|help-panel|dropdown__list|update-bar/);
    expect(css).toMatch(/\.glass \{[^}]*backdrop-filter: none;/);
  });
  it("the card is 24 px with a hairline and the soft shadow; the field is a 46 px pill; the primary button is 50 px black", () => {
    expect(css).toMatch(/--r-card: 24px;/);
    expect(css).toMatch(/--r-field: 23px;/);
    expect(css).toMatch(/--card-shadow: 0 8px 28px rgb\(40 50 90 \/ 0\.08\), 0 1px 2px rgb\(40 50 90 \/ 0\.05\);/);
    expect(css).toMatch(/\.input,[\s\S]*?min-height: 46px;/);
    expect(css).toMatch(/\.btn \{\s*--btn-h: 50px;/);
    expect(css).toMatch(/\.btn:is\(\.btn--primary, \.btn--action\) \{\s*color: #fff;\s*background: var\(--btn-black\);/);
  });
  it("the tab bar: 64 px tall, 20 px from each side, 9 px over the home indicator's room, labels 12 px, the pill 51 px", () => {
    expect(css).toMatch(/--tab-bar-h: 64px;/);
    expect(css).toMatch(/--tab-bar-side: 20px;/);
    expect(css).toMatch(/--tab-bar-bottom: calc\(env\(safe-area-inset-bottom, 0px\) \+ 9px\);/);
    expect(css).toMatch(/\.tabbar__label \{\s*font-size: 0\.75rem;/);
    expect(css).toMatch(/\.tabbar__list > \.glide--tabbar \{[^}]*height: 51px;[^}]*border-radius: 999px;/);
  });
  it("Inter in both type roles, the title 28 px on a phone", () => {
    expect(css).toMatch(/--font-display: var\(--font-shell\);/);
    expect(css).toMatch(/--font-ui: var\(--font-shell\);/);
    expect(css).toMatch(/--fs-h1: 1\.75rem;/);
    expect(css).toMatch(/--fs-h2: 1\.375rem;/);
  });
  it("the status strip, the page's top, theme-color and the manifest are one colour: no band across the top", () => {
    const base = tok("--page-base").toLowerCase();
    expect(readFileSync(join(SRC, "..", "index.html"), "utf8")).toContain(`<meta name="theme-color" content="${base}" />`);
    expect(JSON.parse(readFileSync(join(SRC, "..", "public", "manifest.webmanifest"), "utf8"))).toMatchObject({ theme_color: base, background_color: base });
    expect(styles("base.css")).toMatch(new RegExp(`background: ${base};`));
  });
});

describe("Clips Funded keeps its dark tokens", () => {
  it("tokens-stories.css is tokens.css's first :root block, word for word, on Clips Funded's pane", () => {
    const t = styles("tokens.css");
    const open = t.indexOf(":root {");
    let depth = 0;
    let end = open;
    for (let i = open; i < t.length; i++) {
      if (t[i] === "{") depth++;
      if (t[i] === "}" && --depth === 0) {
        end = i;
        break;
      }
    }
    // The values the page writes or reads at run time on <html> are not copied (they inherit, so the pane sees them live).
    const RUNTIME = ["panel-veil", "plate-veil", "glass-brightness", "backdrop-veil", "light-pay", "titlebar-h", "top-safe", "status-bar-h", "status-shade-h", "top-line"];
    const body = RUNTIME.reduce((b, n) => b.replace(new RegExp(`^  --${n}:[^\\n]*\\n`, "m"), ""), t.slice(open + ":root {".length, end + 1));
    const copy = styles("tokens-stories.css");
    expect(copy).toContain('[data-app-pane="stories"] {');
    const from = copy.indexOf('[data-app-pane="stories"] {') + '[data-app-pane="stories"] {'.length;
    let d = 1;
    let to = from;
    for (; to < copy.length && d > 0; to++) {
      if (copy[to] === "{") d++;
      if (copy[to] === "}") d--;
    }
    // (only the first block is the copy; the conditional blocks after it repeat tokens.css's own media and data rules)
    expect(copy.slice(from, to).trim()).toBe(body.trim());
  });
  it("light.css never names Clips Funded's own classes", () => {
    expect(light).not.toMatch(/\.st-|\.stories-app/);
  });
});

describe("the page change and the lens", () => {
  it("is blurred, a little low and faint, then sharp in about 220 ms; the title leads", () => {
    expect([PAGE_IN_MS, PAGE_IN_TITLE_MS, PAGE_IN_BODY_DELAY_MS, PAGE_IN_ID, PAGE_IN_EASE]).toEqual([220, 180, 20, "page-in", "cubic-bezier(0.2, 0.7, 0.2, 1)"]);
  });
  it("animates each part of the page's root, never the root, the title first", () => {
    const calls: { el: string; frames: Keyframe[]; opts: KeyframeAnimationOptions }[] = [];
    const part = (name: string) => ({ animate: (frames: Keyframe[], opts: KeyframeAnimationOptions) => calls.push({ el: name, frames, opts }), getAnimations: () => [] });
    const root = { children: [part("title"), part("body")] };
    const main = { animate: vi.fn(), lastElementChild: root, children: [root] } as unknown as HTMLElement;
    expect(playPageIn(main)).toBe(2);
    expect((main as unknown as { animate: ReturnType<typeof vi.fn> }).animate).not.toHaveBeenCalled();
    expect(calls.map((c) => c.el)).toEqual(["title", "body"]);
    expect(calls[0]!.frames[0]).toMatchObject({ opacity: 0.45, filter: "blur(8px)", transform: "translateY(6px)" });
    expect(calls[0]!.opts).toMatchObject({ duration: 180, delay: 0, fill: "backwards" });
    expect(calls[1]!.opts).toMatchObject({ duration: 220, delay: 20 });
  });
  it("the lens and its watchers are off in the light look", () => {
    expect(LENS_ON).toBe(false);
  });
});

describe("Review's light block (styles/review.css after the marker)", () => {
  const rv = styles("review.css");
  const block = strip(rv.slice(rv.indexOf("/*@light-look*/")));
  it("exists, sits after the marker and the dark system's tests do not read it", () => {
    expect(rv).toContain("/*@light-look*/");
    expect(block.length).toBeGreaterThan(500);
  });
  it("draws hairlines only, no cursor, no blur, no lens", () => {
    expect(block).not.toMatch(/cursor\s*:/);
    expect(block).not.toMatch(/backdrop-filter|filter:\s*blur/);
    const widths = [...block.matchAll(/\bborder(?:-top|-bottom|-left|-right)?:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
    expect(widths.length).toBeGreaterThan(3);
    expect(widths.filter((w) => w > 1)).toEqual([]);
  });
  it("words are the light tokens (ink, helper grey, accent), never a loose colour", () => {
    const colours = [...block.matchAll(/(?<![-a-z])color:\s*([^;]+);/g)].map((m) => m[1]!.trim());
    expect(colours.length).toBeGreaterThan(10);
    for (const c of colours) expect(c).toMatch(/^var\(--(?:lt-grey|ink|accent|accent-chip-ink|bad)\)$|^#fff$/);
  });
  it("the card's title is 28 px, weight 450, as the page titles are", () => {
    expect(block).toMatch(/\.review-card__hook \{[^}]*font-size: 28px;[^}]*font-weight: 450;/);
  });
});

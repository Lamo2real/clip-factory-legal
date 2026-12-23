// The light look (CONTRACTS §115, ADR-181, the owner's recording of 18 Dec 2026): its own rules, so the dark system's
// tests (background, glassInk, designTokens ... which read the sheets through test/lightSplit.ts) keep guarding what
// they guarded, and the light look is held to the same kinds of thing here: words reach AA, edges are hairlines, no
// cursor, one blur on the bars, the tab bar's numbers, the page change's timing.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AA, contrast, hexToRgb, type Rgb } from "../src/lib/background.ts";
import { PAGE_IN_BODY_DELAY_MS, PAGE_IN_EASE, PAGE_IN_ID, PAGE_IN_MS, PAGE_IN_TITLE_MS, playPageIn } from "../src/lib/pageIn.ts";
import { LENS_ON } from "../src/app/useLiquidGlass.ts";
import { LIGHT_MARK, LIGHT_SHEETS } from "./lightSplit.ts";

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

describe("the light look's tints, fills and small print", () => {
  const tint = (name: string) => {
    const m = new RegExp(`${name}:\\s*rgb\\((\\d+) (\\d+) (\\d+) / (0?\\.\\d+)\\)`).exec(light)!;
    return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])] as unknown as Rgb, a: Number(m[4]) };
  };
  // A chip or a tile lies on a card, and the darkest card is the 78 % white over the darkest of the page's glows.
  const darkest = ["--page-base", "--page-peach", "--page-lav", "--page-mint", "--page-lilac"].map((t) => mix(WHITE, 0.78, hexToRgb(tok(t))));
  it("words on every tinted chip and tile reach AA", () => {
    for (const [name, words] of [
      ["--tint-vermilion", ["--vermilion-ink", "--lt-ink"]],
      ["--tint-leaf", ["--green-text", "--lt-ink"]],
      ["--tint-amber", ["--warn-ink", "--lt-ink"]],
    ] as const) {
      const { rgb, a } = tint(name);
      for (const card of [...darkest, WHITE])
        for (const w of words) expect(contrast(hexToRgb(tok(w)), mix(rgb, a, card)), `${w} on ${name}`).toBeGreaterThanOrEqual(AA);
    }
    // The counts in the menu and on the tab bar: white on the accent.
    expect(contrast(WHITE, hexToRgb(tok("--accent")))).toBeGreaterThanOrEqual(AA);
  });
  it("status dots and fills stand out 3:1 on a card", () => {
    for (const t of ["--dot-done", "--accent", "--ok", "--bad", "--amber"])
      for (const card of [...darkest, WHITE]) expect(contrast(hexToRgb(tok(t)), card), t).toBeGreaterThanOrEqual(3);
    expect(strip(light)).toMatch(/--dot-now: var\(--accent\);/);
  });
  it("no words under 13 px, but for the phone tab bar's 12 px labels (§115.5, the owner's recording)", () => {
    const dir = join(SRC, "styles");
    const sheets = [...LIGHT_SHEETS, "press.css"].map((f) => [f, readFileSync(join(dir, f), "utf8")] as const);
    const blocks = readdirSync(dir)
      .filter((f) => f.endsWith(".css") && !LIGHT_SHEETS.has(f))
      .map((f) => [f, readFileSync(join(dir, f), "utf8")] as const)
      .filter(([, t]) => t.includes(LIGHT_MARK))
      .map(([f, t]) => [f, t.slice(t.indexOf(LIGHT_MARK))] as const);
    const tiny: string[] = [];
    for (const [file, text] of [...sheets, ...blocks])
      for (const [, sel, body] of strip(text).matchAll(/([^{}]+)\{([^{}]*)\}/g))
        for (const m of body!.matchAll(/(?:font-size|--fs-[\w-]+):\s*(\d*\.?\d+)(rem|px)/g)) {
          const px = Number(m[1]) * (m[2] === "rem" ? 16 : 1);
          if (px < 13 && !(px === 12 && sel!.includes(".tabbar__label"))) tiny.push(`${file}: ${sel!.trim()} ${m[0]}`);
        }
    expect(tiny).toEqual([]);
  });
  it("Make clips stays the black pill while it is busy (never the dark system's red)", () => {
    expect(strip(styles("vm-home-jobs.css"))).toMatch(
      /html \.home \.newjob \.btn\.btn--primary:is\(:not\(\[aria-disabled="true"\]\), \.is-loading\) \{\s*background: var\(--btn-black\);/,
    );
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

describe("Clips Funded takes the same shared tokens", () => {
  it("its pane re-declares none of them (light ones reach it from light.css), only that native controls are light", () => {
    const sheet = styles("tokens-stories.css").replace(/\/\*[\s\S]*?\*\//g, "").trim();
    expect(sheet).toBe('[data-app-pane][data-app-pane="stories"] {\n  color-scheme: light;\n}');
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

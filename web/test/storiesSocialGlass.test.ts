// Clip Factory Stories › Social accounts and the setup on the liquid glass (styles/GLASS-CONTRACT.md): their four style
// files use the contract's tokens only (no old names, no Clip Factory radii, no colour written out, no token defined
// here), and every word on their boxes reaches 4.5:1 over the worst each look can show: Ember's lightest light, a
// white or busy desktop or photo (See-through Clear), a white photo (Picture), and Frosted, all under the one grey glass
// (CONTRACTS §63 G14: every pane Clip Factory's --glass-smoke, the tiles and the current step the lighter grey of a
// row, the words always light). Notes and tinted cards are the card's grey (their tone lives in their marks); wells are
// deeper still. From look.ts only what the contract lists (veilsFor, for the page veil); every colour and alpha comes
// from glass-tokens.css, so a change there is checked here.
import { readFileSync } from "node:fs";
import { legacy } from "./lightSplit.ts";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GLASS_SMOKE } from "../src/lib/background.ts";
import { veilsFor, type StoriesLook } from "../src/stories/look.ts";

type Rgb = readonly [number, number, number];
/** WCAG 2.x colour maths, Stories' own copy for this check. */
const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: Rgb) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a: Rgb, b: Rgb) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};
/** `top` at `alpha` over `under`. */
const mix = (top: Rgb, under: Rgb, alpha: number): Rgb => top.map((c, i) => c * alpha + under[i]! * (1 - alpha)) as unknown as Rgb;
/** CSS saturate(s) on one colour (the filter matrix, clamped): what a bar's or a liquid hero's filter does to the stage. */
const saturate = ([r, g, b]: Rgb, s: number): Rgb => {
  const k = (v: number) => Math.max(0, Math.min(255, v));
  return [
    k((0.2126 + 0.7874 * s) * r + (0.7152 - 0.7152 * s) * g + (0.0722 - 0.0722 * s) * b),
    k((0.2126 - 0.2126 * s) * r + (0.7152 + 0.2848 * s) * g + (0.0722 - 0.0722 * s) * b),
    k((0.2126 - 0.2126 * s) * r + (0.7152 - 0.7152 * s) * g + (0.0722 + 0.9278 * s) * b),
  ];
};
const hexToRgb = (hex: string): Rgb => [0, 2, 4].map((i) => parseInt(hex.replace("#", "").slice(i, i + 2), 16)) as unknown as Rgb;
const toHex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const WHITE: Rgb = [255, 255, 255];

const DIR = join(import.meta.dirname, "..", "src", "stories", "styles");
const FILES = ["social.css", "st-connections.css", "st-social-rows.css", "st-social-auth.css", "st-setup.css"] as const;
// The dark system's sheets (the light look's block is cut: test/storiesLightLook.test.ts holds it).
const read = (f: string) => legacy(f, readFileSync(join(DIR, f), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
const css = Object.fromEntries(FILES.map((f) => [f, read(f)])) as Record<(typeof FILES)[number], string>;
const tokensCss = read("glass-tokens.css");

function rules(text: string): { selector: string; body: string }[] {
  return Array.from(text.matchAll(/([^{}]+)\{([^{}]*)\}/g)).map((m) => ({ selector: m[1]!.trim(), body: m[2]! }));
}
function decl(body: string, prop: string): string | undefined {
  for (const d of body.split(/;(?![^(]*\))/)) {
    const at = d.indexOf(":");
    if (at > 0 && d.slice(0, at).trim() === prop) return d.slice(at + 1).trim();
  }
  return undefined;
}
/** A token's value in glass-tokens.css (the first .stories-app block). */
function token(name: string): string {
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(tokensCss);
  expect(m, name).not.toBeNull();
  return m![1]!.trim();
}
const hex = (name: string): Rgb => hexToRgb(token(name));
const channels = (name: string): Rgb => token(name).split(/\s+/).map(Number) as unknown as Rgb;
const alphaOf = (value: string, channel: string): number => Number(new RegExp(`rgb\\(var\\(${channel}\\)\\s*/\\s*([\\d.]+)\\)`).exec(value)?.[1]);
/** What the look blocks of glass-tokens.css set a token to (`.stories-app[data-look="picture"]`, …): the last one wins. */
const lookToken = (look: string, name: string): string | undefined => {
  let out: string | undefined;
  for (const r of rules(tokensCss)) if (r.selector.split(",").some((sel) => sel.trim() === `.stories-app[data-look="${look}"]`)) out = decl(r.body, name) ?? out;
  return out;
};
/** The rows that only show and the developer-app tile. */
const ROWS = /^(\.st-(who|auth|app|limits|agent|setup__model)|\.st-setup__facts li)$/;

describe("the social screens' styles keep the contract", () => {
  it("use the contract's tokens only: no old names, no Clip Factory radii, no colour written out, no token defined", () => {
    const old = /var\(--st-(ink|ink-soft|ink-hint|sun|sun-ink|sun-top|sun-bottom|sun-hover|sun-deep|on-sun|ember|panel|panel-strong|panel-hover|stage|s-fill|s-fill-2|s-fill-3|s-ink-2|shadow|shadow-soft|s-soft|s-lift|glow-sun|glow-sun-hover|sun-rgb|ember-rgb)\)/g;
    for (const f of FILES) {
      expect(css[f].match(old) ?? [], `${f}: old token names`).toEqual([]);
      expect(css[f].match(/var\(--r-[a-z]+\)/g) ?? [], `${f}: Clip Factory's radii`).toEqual([]);
      expect(css[f].match(/#[0-9a-f]{3,8}\b|rgba?\(\s*\d/gi) ?? [], `${f}: colours written out`).toEqual([]);
      expect(css[f].match(/(^|[{;\s])--st-[a-z0-9-]+\s*:/g) ?? [], `${f}: tokens defined outside glass-tokens.css`).toEqual([]);
    }
  });

  it("colour Social accounts' rows and their platform page with the contract's inks: the orange accent only as a shape", () => {
    const inks = /^var\(--st-(text-strong|text|text-soft|text-amber|coral-ink|mint-ink|sky-ink|on-cream|on-accent)\)$/;
    const off: string[] = [];
    for (const r of rules(css["st-social-rows.css"])) {
      const c = decl(r.body, "color");
      if (c !== undefined && !inks.test(c)) off.push(`${r.selector} { color: ${c} }`);
    }
    expect(off).toEqual([]);
    // Updated on purpose for CONTRACTS §R.12 (the reel look): the done mark is a small tile of the glass row step with
    // the mint check, no accent fill and no glow (one accent thing a screen at rest), never a disc; the to-do tile is
    // the well. The way in turns the lighter grey with light words on a hover.
    const done = rules(css["st-social-rows.css"]).find((r) => r.selector === ".st-social-row__done")!;
    expect(decl(done.body, "background")).toBe("var(--st-fill-control)");
    expect(decl(done.body, "color")).toBe("var(--st-mint-ink)");
    expect(decl(done.body, "box-shadow")).toBeUndefined();
    const tiles = rules(css["st-social-rows.css"]).find((r) => r.selector === ".st-social-row__done,\n.st-social-row__todo")!;
    expect(decl(tiles.body, "border-radius")).toBe("var(--r8)");
    const go = rules(css["st-social-rows.css"]).find((r) => r.selector === ".st-social-row:hover .st-social-row__go")!;
    expect([decl(go.body, "background"), decl(go.body, "color")]).toEqual(["var(--st-cream)", "var(--st-on-cream)"]);
    // Two rows a line at most (each at least half the line), one on a phone; the radii by kind: surface, control, inner.
    const list = rules(css["st-social-rows.css"]).find((r) => r.selector === ".st-social-rows")!;
    expect(decl(list.body, "grid-template-columns")).toBe("repeat(auto-fill, minmax(max(min(100%, 340px), calc((100% - var(--s9)) / 2)), 1fr))");
    // The radii nest (dimensions.css): the link in the wrap's glass at R6 (R5 − B − S6), the logo tile hugging the
    // link's left corners at R3 less the link's padding (S2; S4 on a phone).
    const radius = (sel: string) => decl(rules(css["st-social-rows.css"]).find((r) => r.selector === sel)!.body, "border-radius");
    expect([radius(".st-social-row"), radius(".st-social-row__mark.st-conn__mark")]).toEqual(["var(--r6)", "calc(var(--r3) - var(--s2))"]);
    // The wrap is a glass surface (glass.css rounds it), and no glass moves on hover: only the link's fill changes.
    const hovers = rules(css["st-social-rows.css"]).filter((r) => /:hover/.test(r.selector));
    expect(hovers.length).toBeGreaterThanOrEqual(2);
    for (const r of hovers) expect(decl(r.body, "transform"), r.selector).toBeUndefined();
    expect(css["st-social-rows.css"]).not.toMatch(/\.st-social-row-wrap[^{]*:hover/);
  });

  it("round every corner from the dimension codes (R1 to R11, or one worked out from them: concentric)", () => {
    for (const f of FILES)
      for (const m of css[f].matchAll(/border-radius:\s*([^;]+);/g)) expect(m[1], `${f}: ${m[0]}`).toMatch(/^(var\(--r\d+\)|calc\(var\(--r\d+\) - var\(--s\d+\)\))$/);
  });

  it("fill the tiles inside a card with the lighter grey glass of a row (one grey glass, §63 G14)", () => {
    const rows = FILES.flatMap((f) => rules(css[f]).map((r) => ({ f, ...r }))).filter((r) => ROWS.test(r.selector));
    expect(rows.length).toBe(7);
    for (const r of rows) expect(decl(r.body, "background"), `${r.f}: ${r.selector}`).toBe("var(--st-fill-control)");
    expect(token("--st-fill-control")).toBe("var(--st-cream)");
    // Loose on a picture or the desktop a control is a pane of its own: the one grey smoke.
    expect(lookToken("window", "--st-fill-control")).toBe("rgb(var(--st-veil-rgb) / var(--st-veil-card))");
    expect(lookToken("picture", "--st-fill-control")).toBe("rgb(var(--st-veil-rgb) / var(--st-veil-card))");
    // Nothing with words is lit with raw cream: a lift only ever comes from the tokens.
    const lit: string[] = [];
    for (const f of FILES) for (const r of rules(css[f])) if (/--st-cream-rgb/.test(decl(r.body, "background") ?? "")) lit.push(`${f}: ${r.selector}`);
    expect(lit).toEqual([]);
  });

  it("every note, ask and card that needs the owner is the card's one grey (its tone in its marks only)", () => {
    const tinted = (FILES.flatMap((f) => rules(css[f]).map((r) => ({ f, ...r }))) as { f: string; selector: string; body: string }[]).filter((r) =>
      /^\.st-(note--[a-z]+|sure|intended|conn--(needs_reconnect|same_as_clips|choose_account)|setupcard|continue)$|^\.st-conn--needs_reconnect,/.test(r.selector),
    );
    expect(tinted.length).toBeGreaterThanOrEqual(9);
    for (const r of tinted) {
      const bg = decl(r.body, "background");
      if (!bg) continue;
      expect(bg, `${r.f}: ${r.selector}`).toBe("var(--st-tint-card)");
    }
  });
});

describe("every word on the social screens' boxes reaches 4.5:1 over all three backgrounds", () => {
  const VEIL = channels("--st-veil-rgb");
  const WELL = channels("--st-well-rgb");
  const TONES = { coral: channels("--st-coral-rgb"), mint: channels("--st-mint-rgb"), sky: channels("--st-sky-rgb"), amber: channels("--st-amber-rgb") };
  const FILL_WELL = alphaOf(token("--st-fill-well"), "--st-well-rgb");
  /** `rgba(r, g, b, a)` from the tokens. */
  const rgba = (name: string): { rgb: Rgb; a: number } => {
    const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(token(name));
    expect(m, name).not.toBeNull();
    return { rgb: [Number(m![1]), Number(m![2]), Number(m![3])], a: Number(m![4]) };
  };
  const ROW = rgba("--st-cream");
  const SELECTED = rgba("--st-selected");
  const ON_GLASS = ["--st-text-strong", "--st-text", "--st-text-soft", "--st-text-amber", "--st-coral-ink", "--st-mint-ink", "--st-sky-ink"].map((n) => [n, hex(n)] as const);
  const IN_WELLS = [...ON_GLASS, ["--st-text-muted", hex("--st-text-muted")] as const];
  const ON_GREY = ["--st-on-cream", "--st-on-cream-soft", "--st-on-cream-orange", "--st-text-strong", "--st-text"].map((n) => [n, hex(n)] as const);
  const lightest = (spots: readonly Rgb[]): Rgb => spots.reduce((a, b) => (luminance(b) > luminance(a) ? b : a));
  // The stage the tokens draw for Ember: its base and two lights at their full strength, here stacked on one pixel
  // (more than the stage ever shows: they sit in opposite corners), through every saturate a filter puts on it.
  const C1 = hex("--st-stage-c1");
  const C2 = channels("--st-stage-c2-rgb");
  const C3 = channels("--st-stage-c3-rgb");
  const [A2, A3] = [Number(token("--st-stage-a2")), Number(token("--st-stage-a3"))];
  const SATS = [1, Number(token("--st-saturate")), Number(token("--st-saturate-lens"))];
  const through = (c: Rgb): Rgb[] => SATS.map((k) => saturate(c, k));
  const EMBER_LIGHTEST = lightest([C1, mix(C2, C1, A2), mix(C3, C1, A3), mix(C3, mix(C2, C1, A2), A3)].flatMap((c) => through(c)));
  const ember: StoriesLook = { mode: "colours", strength: "clear", colours: [toHex(C1), toHex(C2), toHex(C3)], picture: null };
  /** Each look: the lightest pixel under the glass and its page veil (the only per-look number left). */
  const looks = [
    { name: "Colours › Ember", under: EMBER_LIGHTEST, page: veilsFor(ember, "none").page },
    { name: "Picture over white", under: lightest(through(WHITE)), page: 0 },
    { name: "See-through Clear over white", under: WHITE, page: 0 },
    { name: "See-through Frosted over white", under: WHITE, page: veilsFor({ ...ember, mode: "see-through", strength: "frosted" }, "liquid").page },
  ];

  it("the looks are one grey glass: Clip Factory's smoke, no saturate, the same rgb 44", () => {
    expect(token("--st-veil-one")).toBe("var(--glass-smoke, 0.8)");
    expect(GLASS_SMOKE).toBe(0.8);
    expect(VEIL).toEqual([44, 44, 44]);
    expect(SATS).toEqual([1, 1, 1]);
    expect(looks[3]!.page).toBeGreaterThanOrEqual(0.3);
  });

  for (const look of looks)
    it(look.name, () => {
      const low: string[] = [];
      const check = (where: string, bg: Rgb, inks: readonly (readonly [string, Rgb])[]) => {
        for (const [name, ink] of inks) {
          const ratio = contrast(ink, bg);
          if (ratio < 4.5) low.push(`${name} on ${where}: ${ratio.toFixed(2)}`);
        }
      };
      const under = mix(VEIL, look.under, look.page);
      const card = mix(VEIL, under, GLASS_SMOKE);
      const row = mix(ROW.rgb, card, ROW.a);
      check("a card, a hero, a note that needs the owner", card, ON_GLASS);
      check("a tile that only shows", row, ON_GLASS);
      check("a well in a tile", mix(WELL, row, FILL_WELL), IN_WELLS);
      check("a well on a card", mix(WELL, card, FILL_WELL), IN_WELLS);
      for (const [tone, rgb] of Object.entries(TONES)) {
        // A tone chip: its tone cut over the deep well (st-parts.css .st-chip--*), on the card.
        check(`a ${tone} chip`, mix(rgb, mix(WELL, card, 0.42), 0.12), ON_GLASS.filter(([n]) => n !== "--st-text-muted"));
      }
      check("a step's Later chip", mix(TONES.amber, mix(WELL, card, 0.42), 0.14), [["--st-text-amber", hex("--st-text-amber")]]);
      // The current step: the lighter grey (selected) with light words, and its Later chip the row's grey on it.
      const current = mix(SELECTED.rgb, card, SELECTED.a);
      check("the current step", current, ON_GREY);
      check("the current step's Later chip", mix(ROW.rgb, current, ROW.a), [["--st-on-cream-orange", hex("--st-on-cream-orange")]]);
      expect(low).toEqual([]);
    });
});

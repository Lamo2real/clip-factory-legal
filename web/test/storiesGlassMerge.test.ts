// Clip Factory Stories' liquid glass, the points the merge of the screens settled (styles/GLASS-CONTRACT.md), now one
// grey glass (CONTRACTS §63 G14, 2026-11-30): a glass control is the lighter grey of a row, its words at 4.5:1 at rest
// and hovered on a pane over a pure white pixel; a tinted tile and a tinted liquid hero are the card's one grey (no
// tone on the pane, its tone colours its marks only); the shell's
// chips keep their words at 4.5:1 over a white desktop or photo on every glass they sit on; and the
// Dashboard's Continue and setup cards are styled in st-dashboard.css only, their fill and rest shadow left to the
// glass classes; and the font faces (both apps', CONTRACTS §59) are in the main stylesheet only, never in Stories'
// chunk, so no face arrives while Clip Factory is on screen (it would repaint Clip Factory's words a pixel off). Every
// number comes from the stylesheets, so a change there is checked here.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BONE, GLASS_ROW_LIFT, GLASS_ROW_SMOKE, GLASS_SELECTED_LIFT_MAX, SMOKE, glassOver, rowOver } from "../src/lib/background.ts";
import { PRESETS, WHITE, contrast, hexToRgb, luminance, mix, stageSpots, type Rgb } from "../src/stories/look.ts";

const DIR = join(import.meta.dirname, "..", "src", "stories", "styles");
const read = (f: string) => readFileSync(join(DIR, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const TOKENS = read("glass-tokens.css");
const GLASS = read("glass.css");

/** A token's first value in glass-tokens.css (the one on .stories-app). */
function token(name: string): string {
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(TOKENS);
  if (!m) throw new Error(`${name} is not defined`);
  return m[1]!.trim();
}
const channels = (name: string): Rgb => token(name).split(/\s+/).map(Number) as unknown as Rgb;
/** `rgb(var(--x-rgb) / a)`, `rgb(r g b / a)`, `rgba(r, g, b, a)` or `var(--st-x)` from the tokens, as a colour and its alpha. */
function fill(value: string): { rgb: Rgb; a: number } {
  const ref = /^var\((--st-[a-z0-9-]+)\)$/.exec(value);
  if (ref) return fill(token(ref[1]!));
  const v = /^rgb\(var\((--st-[a-z0-9-]+)\)\s*\/\s*([\d.]+)\)$/.exec(value);
  if (v) return { rgb: channels(v[1]!), a: Number(v[2]) };
  const n = /^rgb\((\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\)$/.exec(value);
  if (n) return { rgb: [Number(n[1]), Number(n[2]), Number(n[3])], a: Number(n[4]) };
  const c = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);
  if (c) return { rgb: [Number(c[1]), Number(c[2]), Number(c[3])], a: Number(c[4]) };
  throw new Error(`not a plain fill: ${value}`);
}
const lightest = (spots: readonly Rgb[]): Rgb => spots.reduce((a, b) => (luminance(b) > luminance(a) ? b : a));
/** One grey glass (CONTRACTS §63 G14): the pane over `under`, Clip Factory's numbers (lib/background.ts). */
const pane = (under: Rgb): Rgb => glassOver(under);
/** A row inside a pane over `under` (the pane, smoke 0.34 of 44, then bone at `lift`), exactly as Clip Factory's row. */
const row = (under: Rgb, lift = GLASS_ROW_LIFT): Rgb => rowOver(under, lift);
/** A row's own two layers over whatever is right under it. */
const rowLayers = (under: Rgb, lift = GLASS_ROW_LIFT): Rgb => mix(BONE, mix(SMOKE, under, GLASS_ROW_SMOKE), lift);

describe("a glass control: the lighter grey glass of a row (one grey glass, §63 G14)", () => {
  const text = hexToRgb(token("--st-text"));
  const rest = fill(token("--st-fill-control"));
  const hover = fill(token("--st-fill-control-hover"));
  const lift = fill(token("--st-fill-control-lift"));

  it("is the one colour that lays a row's two layers (smoke 0.34 of rgb 44, bone 0.13), hover and lift a row at 0.15", () => {
    for (const under of [WHITE, [0, 0, 0] as Rgb, hexToRgb(token("--st-base")), [120, 140, 200] as Rgb]) {
      const drawn = mix(rest.rgb, under, rest.a);
      const want = rowLayers(under);
      for (let i = 0; i < 3; i++) expect(Math.abs(drawn[i]! - want[i]!), `rest over ${under}`).toBeLessThanOrEqual(1);
      const up = mix(hover.rgb, under, hover.a);
      const wantUp = rowLayers(under, GLASS_SELECTED_LIFT_MAX);
      for (let i = 0; i < 3; i++) expect(Math.abs(up[i]! - wantUp[i]!), `hover over ${under}`).toBeLessThanOrEqual(1);
    }
    expect(lift).toEqual(hover);
  });

  for (const preset of PRESETS)
    it(`keeps its words at 4.5:1 at rest and hovered on a pane over ${preset.name}'s lightest pixel and over pure white`, () => {
      for (const under of [lightest(stageSpots(preset.colours)), WHITE]) {
        expect(contrast(text, mix(rest.rgb, pane(under), rest.a)), "at rest").toBeGreaterThanOrEqual(4.5);
        expect(contrast(text, mix(hover.rgb, pane(under), hover.a)), "hovered").toBeGreaterThanOrEqual(4.5);
      }
    });

  it("on a glass card its hover is the row's lift (a step lighter than at rest)", () => {
    expect(TOKENS).toMatch(/\.stories-app:not\(\[data-look="window"\]\):not\(\[data-look="picture"\]\) \.st-glass:not\(\.st-glass--control\) \{\s*--st-fill-control-hover: var\(--st-fill-control-lift\);/);
    for (const under of [WHITE, hexToRgb(token("--st-base"))])
      expect(luminance(mix(lift.rgb, pane(under), lift.a)), `over ${under}`).toBeGreaterThan(luminance(mix(rest.rgb, pane(under), rest.a)));
  });
});

describe("a tinted surface is the one grey glass (owner, 2026-11-30: glass with no colour; §63 G14)", () => {
  const rule = (css: string, selector: string) => {
    const at = css.indexOf(`${selector} {`);
    expect(at, selector).toBeGreaterThanOrEqual(0);
    return css.slice(at, css.indexOf("}", at));
  };

  it("every pane kind lays the same smoke: --glass-smoke, Clip Factory's", () => {
    expect(token("--st-veil-one")).toBe("var(--glass-smoke, 0.8)");
    for (const kind of ["card", "tinted", "hero", "rail", "bar", "float"]) expect(token(`--st-veil-${kind}`), kind).toBe("var(--st-veil-one)");
    expect(channels("--st-veil-rgb")).toEqual([44, 44, 44]);
    expect(token("--st-tint-tinted")).toBe("var(--st-tint-card)");
    expect(token("--st-tint-hero")).toBe("var(--st-tint-card)");
    expect(token("--st-tint-rail")).toBe("var(--st-tint-card)");
  });

  it(".st-glass--tinted: the card's grey; the tone colours its marks only, never the pane", () => {
    const body = rule(GLASS, ".st-glass--tinted");
    expect(body).toContain("var(--st-tint-tinted)");
    expect(body).not.toContain("--st-tone-rgb");
    expect(body).not.toContain("--st-tint-lift-rgb");
  });

  it(".st-lens--tinted: a hero that says something is the one grey too (its warning lives in its chip, icon and words)", () => {
    const CONN = read("st-connections.css");
    for (const sel of [".st-conn--choose_account", ".st-conn--needs_reconnect,\n.st-conn--same_as_clips"]) {
      const body = rule(CONN, sel);
      expect(body).toContain("var(--st-tint-card)");
      expect(body).not.toMatch(/--st-(amber|coral|mint|sky|action)-rgb|--st-tint-lift-rgb/);
    }
    expect(GLASS).not.toMatch(/\.is-liquid[^{]*\{[^}]*background/);
  });

  it("the words on it keep 4.5:1 over a pure white pixel", () => {
    for (const n of ["--st-text", "--st-text-soft", "--st-text-amber", "--st-coral-ink"]) expect(contrast(hexToRgb(token(n)), pane(WHITE)), n).toBeGreaterThanOrEqual(4.5);
  });
});

describe("a chip over a picture or the desktop (st-parts.css), on the glass it sits on", () => {
  const PARTS = read("st-parts.css");
  const LOOSE = '.stories-app:is([data-look="window"], [data-look="picture"]) .st-chip';
  const body = (selector: string) => {
    const at = PARTS.indexOf(`${selector} {`);
    expect(at, selector).toBeGreaterThanOrEqual(0);
    return PARTS.slice(at, PARTS.indexOf("}", at));
  };
  const well = channels("--st-well-rgb");
  const wellAlpha = Number(/rgb\(var\(--st-well-rgb\) \/ ([\d.]+)\)/.exec(body(LOOSE))![1]);
  const TONES = { sun: "--st-amber-rgb", coral: "--st-coral-rgb", mint: "--st-mint-rgb", sky: "--st-sky-rgb" } as const;
  const inkOf = (tone: keyof typeof TONES | null) => {
    const m = /color:\s*var\((--st-[a-z-]+)\)/.exec(body(tone ? `.st-chip--${tone}` : ".st-chip"));
    return hexToRgb(token(m![1]!));
  };
  // The one grey pane over pure white, bare, a row on it or the selected pill (§63 G14).
  const surfaces: [string, Rgb][] = [
    ["pane", pane(WHITE)],
    ["row", row(WHITE)],
    ["selected", row(WHITE, GLASS_SELECTED_LIFT_MAX)],
  ];

  it("keeps the plain chip's words at 4.5:1", () => {
    expect(wellAlpha).toBeGreaterThan(0);
    for (const [where, under] of surfaces) expect(contrast(inkOf(null), mix(well, under, wellAlpha)), where).toBeGreaterThanOrEqual(4.5);
  });

  for (const tone of Object.keys(TONES) as (keyof typeof TONES)[])
    it(`keeps the ${tone} chip's words at 4.5:1 (its tone cut over the well)`, () => {
      const rule = body(`${LOOSE}--${tone}`);
      const cut = new RegExp(`rgb\\(var\\(${TONES[tone]}\\) / ([\\d.]+)\\)`).exec(rule);
      expect(cut, tone).not.toBeNull();
      expect(rule).toContain(`rgb(var(--st-well-rgb) / ${wellAlpha})`);
      for (const [where, under] of surfaces) {
        const chip = mix(channels(TONES[tone]), mix(well, under, wellAlpha), Number(cut![1]));
        expect(contrast(inkOf(tone), chip), `${tone} on ${where}`).toBeGreaterThanOrEqual(4.5);
      }
    });
});

describe("a glass pill or round button inside glass over a picture or the desktop (glass-figures.css)", () => {
  const FIGURES = read("glass-figures.css");
  const rule = /\.stories-app:is\(\[data-look="window"\], \[data-look="picture"\]\) :is\(\.st-glass:not\(\.st-glass--control\), \.st-plate\) \{([^}]*)\}/.exec(TOKENS);

  it("is the lighter grey glass of a row there, never a second smoke (and the highlighted card decides its own)", () => {
    expect(rule, "the rule on glass surfaces and plates").not.toBeNull();
    expect(rule![1]).toMatch(/--st-fill-figure: var\(--st-cream\);/);
    expect(rule![1]).toMatch(/--st-fill-figure-hover: var\(--st-cream-hover\);/);
    expect(TOKENS).toMatch(/\.stories-app \.st-cream \{\s*--st-fill-figure: initial;\s*--st-fill-figure-hover: initial;/);
    for (const figure of [".st-pill {", ".st-round-btn {"]) {
      const at = FIGURES.indexOf(figure);
      expect(at, figure).toBeGreaterThanOrEqual(0);
      expect(FIGURES.slice(at, FIGURES.indexOf("}", at)), figure).toContain("background: var(--st-fill-figure, var(--st-fill-control));");
    }
    for (const hover of ["a.st-pill:hover {", ".st-round-btn:hover {"]) {
      const at = FIGURES.indexOf(hover);
      expect(at, hover).toBeGreaterThanOrEqual(0);
      expect(FIGURES.slice(at, FIGURES.indexOf("}", at)), hover).toContain("background: var(--st-fill-figure-hover, var(--st-fill-control-hover));");
    }
  });

  it("keeps its words at 4.5:1 at rest and hovered over a pure white pixel under the pane", () => {
    const rest = fill(token("--st-cream"));
    const hover = fill(token("--st-cream-hover"));
    expect(luminance(mix(hover.rgb, pane(WHITE), hover.a))).toBeGreaterThan(luminance(mix(rest.rgb, pane(WHITE), rest.a)));
    for (const n of ["--st-text", "--st-text-strong", "--st-text-soft"])
      for (const [state, f] of [["at rest", rest], ["hovered", hover]] as const)
        expect(contrast(hexToRgb(token(n)), mix(f.rgb, pane(WHITE), f.a)), `${n} ${state}`).toBeGreaterThanOrEqual(4.5);
  });
});

describe("the Dashboard's Continue and setup cards", () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".css"));

  it("are styled in st-dashboard.css only (st-setup.css's old copy is gone)", () => {
    for (const f of files) {
      if (f === "st-dashboard.css") continue;
      expect(read(f).match(/\.st-(continue|setupcard)\b/g) ?? [], f).toEqual([]);
    }
  });

  it("leave their fill and rest shadow to the glass classes (.st-glass--hero, .st-glass)", () => {
    const css = read("st-dashboard.css");
    for (const selector of [".st-dash .st-continue", ".st-dash .st-setupcard", ".st-dash .st-setupcard--left"]) {
      const at = css.indexOf(`${selector} {`);
      expect(at, selector).toBeGreaterThanOrEqual(0);
      const body = css.slice(at, css.indexOf("}", at));
      expect(body, selector).not.toMatch(/\bbackground\s*:/);
      expect(body, selector).not.toMatch(/\bbox-shadow\s*:/);
    }
  });
});

describe("Stories' fonts", () => {
  const SRC = join(import.meta.dirname, "..", "src");

  it("are not in the chunk's style sheet: no Stories file declares a face", () => {
    for (const f of readdirSync(DIR).filter((n) => n.endsWith(".css"))) {
      expect(read(f), f).not.toMatch(/@font-face/);
      expect(read(f), f).not.toMatch(/fonts\.css/);
    }
    expect(readdirSync(join(SRC, "stories"))).not.toContain("fonts.ts");
  });

  it("come with the main stylesheet (both apps use them: CONTRACTS §59), so they are on the page from the first paint", () => {
    expect(readFileSync(join(SRC, "styles", "fonts.css"), "utf8")).toMatch(/@font-face/);
    expect(readFileSync(join(SRC, "main.tsx"), "utf8")).toMatch(/^import "\.\/styles\/fonts\.css";$/m);
    expect(readFileSync(join(SRC, "stories", "StoriesApp.tsx"), "utf8")).not.toMatch(/addStoriesFonts|fonts\.ts/);
  });
});

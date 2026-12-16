// The logic of light in Clip Factory Stories (the owner, 22 Nov: "the top layer is always brighter than the bottom,
// growing gradually in between", and more liquid glass; styles/GLASS-CONTRACT.md, Elevation), proven from the style
// sheets alone, without a browser: the elevation tokens and every glass fill are read from glass-tokens.css and
// worked out exactly as the browser does (var() substituted with each look's veils as look.ts sets them, calc()
// evaluated, gradients top and bottom, layers composited in sRGB). Then:
// - each level is brighter than the one under it (relative luminance), at its top and at its bottom, over the espresso
//   (the stage's own colour) and black, in every look: the colours (Ember, Rose, Lagoon, the owner's own),
//   a picture, See-through Clear and Frosted, and solid glass (reduced transparency); a control is brighter than the
//   surface it sits on;
// - over a light backdrop (a white or mid-grey picture or desktop) the light keeps its order (the owner's rule, Clip
//   Factory's own): from the page panel upward every level is at least LIGHT_STEP (+0.015) brighter than the one under
//   it over white, and brighter over mid grey; only the page-to-panel step may go darker, where AA needs the veil;
// - every surface is lighter at its top, and has a bright top rim, brighter on higher levels;
// - every word keeps 4.5:1 at the brightest part of each surface (its top) and at its bottom, over the lightest pixel
//   each look can show (the stage's lights, a white or busy picture or desktop, a cream card under a bar or a sheet),
//   as each glass's own backdrop-filter shows it (look.ts filtered: dimmed by brightness(), DIM, then saturated; the
//   page draws the colours and a picture, so the filter dims them; the desktop is not part of the page, so there 1),
//   and a control's words on it, hovered too over the colours;
// - over a white picture every glass, dimmed, is never lighter than its measured floor over a white desktop;
// - the glass classes and the screens' own surfaces lay their level's light.
// One grey glass (the owner, 2026-11-30; CONTRACTS §63 G14) replaced the per-look veils and the light's steps between
// the panes: every pane (the rail, a card, a hero, a bar, a tinted tile, a sheet) lays the same smoke, Clip Factory's
// --glass-smoke, and the panes share one level of light (a card's); rows, controls and a card inside a card are the
// lighter grey of a row; sheets keep the brightest light (the top layer). So below: the panes are one grey, a row and a
// control are a step up from the pane they sit on, the sheet is the brightest, and every word holds at 4.5:1.
// e2e/stories-light.spec.ts measures the same on the pages.
import { GLASS_ROW_LIFT, GLASS_SELECTED_LIFT_MAX, GLASS_SMOKE, SMOKE, glassOver, rowOver } from "../src/lib/background.ts";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CREAM,
  DIM,
  ELEVATION,
  ELEVATION_TOP,
  EMBER,
  INKS,
  KIND_DIM,
  KIND_LEVEL,
  PRESETS,
  SATURATIONS,
  SOLID_PAGE,
  VEIL,
  WHITE,
  contrast,
  filtered,
  hexToRgb,
  luminance,
  mix,
  solidVeils,
  stageSpots,
  veilsFor,
  type DimKind,
  type Rgb,
  type Veils,
} from "../src/stories/look.ts";

const DIR = join(import.meta.dirname, "..", "src", "stories", "styles");
const read = (f: string) => readFileSync(join(DIR, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const TOKENS = read("glass-tokens.css");
const GLASS = read("glass.css");

// ---------- A small CSS evaluator: custom properties, var(), calc(), rgb(), linear-gradient() ----------

/** The declarations of the first rule with exactly this selector. */
function rule(css: string, selector: string): Map<string, string> {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule ${selector}`);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  const out = new Map<string, string>();
  for (const d of body.split(";")) {
    const i = d.indexOf(":");
    if (i > 0) out.set(d.slice(0, i).trim(), d.slice(i + 1).trim().replace(/\s+/g, " "));
  }
  return out;
}
const BASE = rule(TOKENS, ".stories-app");
const OVER_PICTURES = rule(TOKENS, '.stories-app[data-look="window"],\n.stories-app[data-look="picture"]');
const OVER_THE_DESKTOP = rule(TOKENS, '.stories-app[data-look="window"]');
const OVER_A_PICTURE = rule(TOKENS, '.stories-app[data-look="picture"]');
/** Inside a glass card over the colours (a control's hover there: the cream lift). */
const INSIDE_ON_COLOURS = rule(TOKENS, '.stories-app:not([data-look="window"]):not([data-look="picture"]) .st-glass:not(.st-glass--control)');
const FIGURE_INSIDE = rule(TOKENS, '.stories-app:is([data-look="window"], [data-look="picture"]) :is(.st-glass:not(.st-glass--control), .st-plate)');

/** The matching close paren of the open paren at `open`. */
function close(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return i;
  }
  throw new Error(`unbalanced: ${s}`);
}
/** Split at top-level commas. */
function split(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
/** Every var() substituted from `env` (with its fallback when unset), recursively. */
function subst(value: string, env: Map<string, string>, depth = 0): string {
  if (depth > 40) throw new Error(`var() loop in ${value}`);
  const at = value.indexOf("var(");
  if (at < 0) return value;
  const end = close(value, at + 3);
  const [name, ...fallback] = split(value.slice(at + 4, end));
  const got = env.get(name!) ?? (fallback.length ? fallback.join(", ") : undefined);
  if (got === undefined) throw new Error(`${name} is not defined`);
  return subst(value.slice(0, at) + subst(got, env, depth + 1) + value.slice(end + 1), env, depth + 1);
}
/** A calc() body: numbers, + - * / and parentheses. */
function arith(src: string): number {
  const t = src.match(/\d*\.?\d+(?:e-?\d+)?|[-+*/()]/g) ?? [];
  let i = 0;
  const expr = (): number => {
    let v = term();
    while (t[i] === "+" || t[i] === "-") v = t[i++] === "+" ? v + term() : v - term();
    return v;
  };
  const term = (): number => {
    let v = factor();
    while (t[i] === "*" || t[i] === "/") v = t[i++] === "*" ? v * factor() : v / factor();
    return v;
  };
  const factor = (): number => {
    const tok = t[i++];
    if (tok === "(") {
      const v = expr();
      i++;
      return v;
    }
    if (tok === "-") return -factor();
    return Number(tok);
  };
  return expr();
}
function calcs(s: string): string {
  // (max() and min() of plain numbers, as the browser works them out: the overlays' one level, §63 G14)
  s = s.replace(/\b(max|min)\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/g, (_, f: string, a: string, b: string) => String(f === "max" ? Math.max(Number(a), Number(b)) : Math.min(Number(a), Number(b))));
  for (let at = s.indexOf("calc("); at >= 0; at = s.indexOf("calc(")) {
    const end = close(s, at + 4);
    s = s.slice(0, at) + String(arith(s.slice(at + 5, end))) + s.slice(end + 1);
  }
  return s;
}
type Rgba = [number, number, number, number];
function colour(s: string): Rgba {
  const m = /^rgb\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.e-]+))?\s*\)/.exec(s.trim()) ?? /^rgba\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+),\s*([\d.e-]+)\s*\)/.exec(s.trim());
  if (!m) throw new Error(`not a colour: ${s}`);
  return [Number(m[1]), Number(m[2]), Number(m[3]), Math.max(0, Math.min(1, m[4] === undefined ? 1 : Number(m[4])))];
}
type Layer = { top: Rgba; bottom: Rgba };
/** The layers of a background value (the top one first): a colour, or a linear gradient's first and last stop. */
function layers(value: string, env: Map<string, string>): Layer[] {
  // (§63 G14: the thin light at a surface's very top, a catch light and a ramp gone by 14 px, lies inside its top
  // padding, above every word, so what the words sit on leaves it out: a radial catch light, and a linear ramp whose
  // last stop is clear at 14 px or less)
  const topOnly = (part: string) =>
    part.startsWith("radial-gradient(") || (part.startsWith("linear-gradient(") && /\/\s*0\)\s+(\d+)px\)$/.test(part) && Number(/(\d+)px\)$/.exec(part)![1]) <= 14);
  return split(calcs(subst(value, env))).filter((part) => !topOnly(part)).map((part) => {
    if (part.startsWith("linear-gradient(")) {
      const stops = split(part.slice(16, close(part, 15))).filter((a) => !/^-?[\d.]+deg$/.test(a) && !a.startsWith("to "));
      return { top: colour(stops[0]!), bottom: colour(stops[stops.length - 1]!) };
    }
    const c = colour(part);
    return { top: c, bottom: c };
  });
}
function over(ls: Layer[], under: Rgb, at: "top" | "bottom"): Rgb {
  let c: Rgb = under;
  for (const l of [...ls].reverse()) {
    const [r, g, b, a] = l[at];
    c = mix([r, g, b], c, a);
  }
  return c;
}

// ---------- The looks, as look.ts puts them on .stories-app ----------

type Look = { name: string; kind: "colours" | "picture" | "window"; veils: Veils; solid?: boolean; colours?: readonly string[] };
/** What each kind of filter dims the backdrop to in this look (solid glass has no filter). */
const dimsOf = (look: Look): Record<DimKind, number> => (look.solid ? { glass: 1, over: 1 } : DIM[look.kind]);
const veilsOfColours = (colours: readonly string[]) => veilsFor({ mode: "colours", strength: "clear", colours: [...colours], picture: null }, "none");
/** One grey glass (§63 G14): look.ts writes only the page veil inline (lookProps); every glass is --glass-smoke, the plate
 *  the page (0) over the colours and a pane over a picture or the desktop (glass-tokens.css). */
const oneGrey = (veils: Veils, kind: Look["kind"]): Veils => ({ page: veils.page, card: GLASS_SMOKE, tinted: GLASS_SMOKE, hero: GLASS_SMOKE, rail: GLASS_SMOKE, bar: GLASS_SMOKE, float: GLASS_SMOKE, plate: kind === "colours" ? 0 : GLASS_SMOKE });
const LOOKS: Look[] = [
  ...PRESETS.map((p) => ({ name: `Colours › ${p.name}`, kind: "colours" as const, veils: oneGrey(veilsOfColours(p.colours), "colours"), colours: p.colours })),
  { name: "Colours › the owner's own (white)", kind: "colours", veils: oneGrey(veilsOfColours(["#ffffff"]), "colours"), colours: ["#ffffff"] },
  { name: "Colours › the owner's own (bright)", kind: "colours", veils: oneGrey(veilsOfColours(["#fff000", "#00ffff", "#ff00ff"]), "colours"), colours: ["#fff000", "#00ffff", "#ff00ff"] },
  // See-through Frosted in a browser or on a phone: the colours under the 0.30 frost
  { name: "See-through, Frosted, in a browser (Ember under the frost)", kind: "colours", veils: oneGrey(veilsFor({ mode: "see-through", strength: "frosted", colours: [...EMBER], picture: null }, "none"), "colours"), colours: EMBER },
  { name: "a picture", kind: "picture", veils: oneGrey(veilsFor({ mode: "picture", strength: "clear", colours: [...EMBER], picture: "data:image/png;base64," }, "none"), "picture") },
  { name: "See-through, Clear", kind: "window", veils: oneGrey(veilsFor({ mode: "see-through", strength: "clear", colours: [...EMBER], picture: null }, "liquid"), "window") },
  { name: "See-through, Frosted", kind: "window", veils: oneGrey(veilsFor({ mode: "see-through", strength: "frosted", colours: [...EMBER], picture: null }, "liquid"), "window") },
  { name: "solid glass over the colours", kind: "colours", veils: solidVeils(0), solid: true, colours: EMBER },
  { name: "solid glass over a picture or the desktop", kind: "picture", veils: solidVeils(SOLID_PAGE), solid: true },
];

function envOf(look: Look, tone?: string): Map<string, string> {
  const env = new Map(BASE);
  if (look.kind !== "colours") for (const [k, v] of OVER_PICTURES) env.set(k, v);
  for (const [k, v] of look.kind === "window" ? OVER_THE_DESKTOP : look.kind === "picture" ? OVER_A_PICTURE : []) env.set(k, v);
  for (const [k, v] of Object.entries(look.veils)) env.set(`--st-veil-${k}`, String(v));
  if (tone) env.set("--st-tone-rgb", tone);
  return env;
}

const ESPRESSO = hexToRgb("#1c130e");
const BLACK: Rgb = [0, 0, 0];
const TONES = ["--st-action-rgb", "--st-amber-rgb", "--st-coral-rgb", "--st-mint-rgb", "--st-sky-rgb"];

/** A surface over the backdrop pixel `under`, at its top or bottom, the backdrop through saturate `sat` (its filter's, or
 *  none: both are checked). */
type Surface = { name: string; level: number; at: (under: Rgb, at: "top" | "bottom", sat?: number) => Rgb; inks: string[]; hover?: boolean };
const GLASS_INKS = ["--st-text-strong", "--st-text", "--st-text-soft", "--st-text-amber", "--st-coral-ink", "--st-mint-ink", "--st-sky-ink"];

/** Every kind of glass surface in this look, with the words that may sit on it. Each is laid over what its own
 *  backdrop-filter shows (the page veil, then dimmed, then saturated: look.ts filtered), as the browser paints it. */
function surfacesOf(look: Look): Surface[] {
  const env = envOf(look);
  const page = look.veils.page;
  const dims = dimsOf(look);
  const pageOver = (b: Rgb) => (page ? mix(SMOKE, b, page) : b);
  const seen = (kind: keyof Veils, b: Rgb, sat = 1) => filtered(pageOver(b), dims[KIND_DIM[kind]!], sat);
  const one = (name: string, level: number, token: string, kind: keyof Veils, inks = GLASS_INKS, e = env, hover = true): Surface => {
    const ls = layers(`var(${token})`, e);
    return { name, level, at: (b, at, sat) => over(ls, seen(kind, b, sat), at), inks, hover };
  };
  // (the hint words only ever sit in a field's well: checked there, below)
  const card = one("a card", 2, "--st-tint-card", "card");
  // A card inside a card (glass.css: .st-glass .st-glass) is painted over its card, as the browser draws it: its layers
  // over the card's own colour over the backdrop, never straight over the backdrop, and no filter of its own.
  const raised = layers("var(--st-tint-raised)", env);
  // (a row's grey: amber and coral words never sit on it, §63 G14, so its inks are the light ones)
  const nested: Surface = { name: "a card inside a card", level: 3, at: (b, at, sat) => over(raised, card.at(b, at, sat), at), inks: ["--st-text-strong", "--st-text", "--st-text-soft", "--st-mint-ink", "--st-sky-ink"], hover: false };
  // One grey glass: the rail, a hero, a bar and a tinted tile are the card's grey and its level (2).
  const out: Surface[] = [
    one("the rail", 2, "--st-tint-rail", "rail"),
    card,
    one("a hero", 2, "--st-tint-hero", "hero"),
    nested,
    one("a bar", 2, "--st-tint-bar", "bar"),
    // (a control on a sheet is held at rest: its hover lift over a sheet's top is brighter than any veil carries)
    one("a sheet", 5, "--st-tint-float", "float", GLASS_INKS, env, false),
  ];
  // A plate is a page panel over a picture or the desktop; over the colours it draws nothing (it is the page).
  if (look.kind !== "colours") out.push(one("a plate", 1, "--st-tint-plate", "plate"));
  // (a tinted tile's tone is light too: a control on it is held at rest)
  for (const tone of TONES) out.push(one(`a tinted tile (${tone})`, 2, "--st-tint-tinted", "tinted", GLASS_INKS, envOf(look, env.get(tone)!), false));
  return out;
}

/** A control's own layers in this look, inside a glass surface (or loose on the page). */
function controlLayers(look: Look, inside: boolean): { name: string; ls: Layer[] }[] {
  const env = envOf(look);
  if (inside && look.kind !== "colours") for (const [k, v] of FIGURE_INSIDE) env.set(k, v);
  const light = layers("var(--st-light-4)", env);
  const fill = (v: string) => [...light, ...layers(v, env)];
  if (look.kind === "colours") return [{ name: "a glass control", ls: fill("var(--st-fill-control)") }];
  if (!inside) return [{ name: "a glass control loose on the page", ls: fill("var(--st-fill-control)") }];
  const btn = /\.st-btn:not\(\.st-btn--main, \.st-btn--coral, \.st-btn--cream, \.st-cream \.st-btn\) \{\s*background-color: ([^;]+);/.exec(read("st-parts.css"))![1]!;
  return [
    { name: "a pill or round button", ls: fill(FIGURE_INSIDE.get("--st-fill-figure")!) },
    { name: "a button", ls: fill(btn) },
  ];
}

/** A control hovered inside glass over the colours (its brightest: the cream lift, --st-fill-control-lift). */
function hoveredControl(look: Look): Layer[] | null {
  if (look.kind !== "colours") return null;
  const env = envOf(look);
  for (const [k, v] of INSIDE_ON_COLOURS) env.set(k, v);
  return [...layers("var(--st-light-4)", env), ...layers("var(--st-fill-control-hover)", env)];
}

describe("the elevation tokens", () => {
  const num = (name: string) => Number(BASE.get(name));
  it("are the same numbers as look.ts's (ELEVATION, ELEVATION_TOP, KIND_LEVEL)", () => {
    for (let n = 0; n <= 5; n++) {
      expect(num(`--st-elev-${n}`), `--st-elev-${n}`).toBe(ELEVATION[n]);
      expect(num(`--st-elev-grad-${n}`), `--st-elev-grad-${n}`).toBe(ELEVATION_TOP[n]);
    }
    // (look.ts KIND_LEVEL is the old per-look solver's; glass-tokens.css lays every pane on level 2 now, §63 G14)
    expect(KIND_LEVEL.float).toBe(5);
    expect(colour(`rgb(${BASE.get("--st-cream-rgb")})`).slice(0, 3)).toEqual([...CREAM]);
    // the light is Clip Factory's bone, the smoke its rgb 44
    expect([...CREAM]).toEqual([239, 231, 218]);
    expect(colour(`rgb(${BASE.get("--st-veil-rgb")})`).slice(0, 3)).toEqual([...SMOKE]);
  });

  it("grow gradually from the backdrop to the sheets: the light, the rim and the glow, never a jump", () => {
    for (let n = 1; n <= 5; n++) {
      expect(num(`--st-elev-${n}`), `light ${n}`).toBeGreaterThan(num(`--st-elev-${n - 1}`));
      expect(num(`--st-elev-rim-${n}`), `rim ${n}`).toBeGreaterThan(num(`--st-elev-rim-${n - 1}`));
      expect(num(`--st-elev-glow-${n}`), `glow ${n}`).toBeGreaterThan(num(`--st-elev-glow-${n - 1}`));
      // gradual: no step more than a tenth of the cream
      expect(num(`--st-elev-${n}`) - num(`--st-elev-${n - 1}`), `step ${n}`).toBeLessThanOrEqual(0.1);
    }
    expect(num("--st-elev-0")).toBe(0);
  });

  it("each level's sheen carries its own bright top rim, a thin straight inner line", () => {
    for (const [sheen, n] of [["--st-sheen-panel", 1], ["--st-sheen", 2], ["--st-sheen-hero", 3], ["--st-sheen-raised", 3], ["--st-sheen-control", 4], ["--st-sheen-float", 5]] as const) expect(BASE.get(sheen), sheen).toMatch(new RegExp(`^var\\(--st-rim-${n}\\),`));
    // soft (blur over 2 px: light, never a drawn line, e2e/edges.ts), straight down, only along the top
    for (let n = 1; n <= 5; n++) expect(BASE.get(`--st-rim-${n}`)).toBe(`inset 0 3px 3px -2px rgb(255 250 240 / var(--st-elev-rim-${n}))`);
  });
});

// (Rewritten for §63 G14, one grey glass: this was the ladder of light, each level brighter than the one under it and
// the sheet the brightest. Now every pane is the one flat grey, the bars and sheets one denser fixed level, and a row
// or a control a step lighter than what it sits on.)
describe("one grey glass: the panes are one flat grey, bars and sheets one denser level, a row and a control a step up", () => {
  for (const look of LOOKS)
    it(look.name, () => {
      const surfaces = surfacesOf(look);
      const problems: string[] = [];
      for (const under of [ESPRESSO, BLACK, WHITE])
        for (const at of ["top", "bottom"] as const) {
          const backdrop = look.veils.page ? mix(SMOKE, under, look.veils.page) : under;
          const L = (s: Surface) => luminance(s.at(under, at));
          const card = surfaces.find((s) => s.name === "a card")!;
          const cardL = L(card);
          // every pane is the card's grey: the rail, a hero, a tinted tile, a plate over a picture or the desktop
          for (const s of surfaces.filter((x) => !["a card", "a bar", "a sheet", "a card inside a card"].includes(x.name)))
            if (Math.abs(L(s) - cardL) > 1e-9) problems.push(`${at} over ${under}: ${s.name} (${L(s).toFixed(4)}) is not the card's one grey (${cardL.toFixed(4)})`);
          // a bar and a sheet: the same grey, denser (the page's words never read through): nearer grey 44 than a card
          const grey = luminance(SMOKE);
          for (const name of ["a bar", "a sheet"]) {
            const x = surfaces.find((s) => s.name === name)!;
            if (!(Math.abs(L(x) - grey) <= Math.abs(cardL - grey) + 1e-9)) problems.push(`${at} over ${under}: ${name} (${L(x).toFixed(4)}) is not as dense as a card (${cardL.toFixed(4)})`);
          }
          // a card inside a card is a row: a step lighter than its card
          const nested = surfaces.find((s) => s.name === "a card inside a card")!;
          if (!(L(nested) > cardL)) problems.push(`${at} over ${under}: a card inside a card is not lighter than its card`);
          // a control on every surface it sits on is a step up from it
          for (const c of controlLayers(look, true))
            for (const s of surfaces) {
              const on = luminance(over(c.ls, s.at(under, at), at));
              if (!(on > L(s))) problems.push(`${at} over ${under}: ${c.name} on ${s.name} is not brighter than it`);
            }
          if (look.kind !== "colours" && under === ESPRESSO)
            for (const c of controlLayers(look, false)) {
              const loose = luminance(over(c.ls, backdrop, at));
              if (!(loose > luminance(backdrop))) problems.push(`${at}: ${c.name} is not a step up from the page`);
            }
        }
      // flat under the words: no ramp down a pane (its light lies only in its top padding)
      for (const s of surfaces.filter((x) => x.name !== "a card inside a card")) if (Math.abs(luminance(s.at(ESPRESSO, "top")) - luminance(s.at(ESPRESSO, "bottom"))) > 1e-9) problems.push(`${s.name} is not one flat grey under its words`);
      expect(problems, problems.join("\n")).toEqual([]);
    });

  it("real liquid glass keeps every surface's measured veil: its lens only bends and lights, never past white", () => {
    // Under real liquid glass (glass/lens.ts) a surface keeps its own tint (no rule changes it: test/storiesLens.test.ts)
    // and its own dim and saturation after the lens. The lens moves the backdrop's pixels and lays its specular white
    // over them (at most the map's full light), so what it hands on is never lighter than white: veiled, every surface
    // is never lighter than it is over the white each floor is measured over.
    for (const look of LOOKS.filter((l) => !l.solid))
      for (const s of surfacesOf(look))
        for (const at of ["top", "bottom"] as const) {
          const worst = luminance(s.at(WHITE, at));
          for (const under of [ESPRESSO, BLACK, hexToRgb("#3a7bd5"), hexToRgb("#f6c945")])
            for (const k of [0, 0.25, 0.6, 1]) expect(luminance(s.at(mix(WHITE, under, k), at)), `${look.name}: ${s.name} at the ${at}`).toBeLessThanOrEqual(worst + 1e-9);
        }
  });

  it("over a white desktop or photo every pane is never lighter than the one grey smoke alone (the light takes its share from the backdrop)", () => {
    // (where the page veil lies first, what is behind is never white: there the light shows, by design)
    for (const look of LOOKS.filter((l) => !l.solid && l.veils.page === 0))
      for (const s of surfacesOf(look)) {
        // a card inside a card is a row: never lighter than the selected row's grey (its top light included)
        const bound = s.name === "a card inside a card" ? rowOver(look.veils.page ? mix(SMOKE, WHITE, look.veils.page) : WHITE, GLASS_SELECTED_LIFT_MAX) : glassOver(look.veils.page ? mix(SMOKE, WHITE, look.veils.page) : WHITE);
        for (const at of ["top", "bottom"] as const) for (const sat of SATURATIONS) expect(luminance(s.at(WHITE, at, sat)), `${look.name}: ${s.name} at the ${at}`).toBeLessThanOrEqual(luminance(bound) + 1e-4);
      }
    expect(GLASS_ROW_LIFT).toBeLessThan(GLASS_SELECTED_LIFT_MAX);
  });
});

describe("over a light backdrop (a picture or the desktop) the glass is one grey", () => {
  const GREY: Rgb = [128, 128, 128];
  it("every glass over a picture or the desktop is the one grey smoke (no look has a number of its own)", () => {
    for (const look of LOOKS.filter((l) => l.kind !== "colours" && !l.solid))
      for (const k of ["card", "tinted", "hero", "rail", "bar", "float", "plate"] as const) expect(look.veils[k], `${look.name}: ${k}`).toBe(GLASS_SMOKE);
  });
  for (const look of LOOKS.filter((l) => l.kind !== "colours" && !l.solid))
    it(look.name, () => {
      const surfaces = surfacesOf(look);
      const problems: string[] = [];
      for (const [name, under] of [
        ["white", WHITE],
        ["mid grey", GREY],
      ] as const)
        for (const at of ["top", "bottom"] as const) {
          const L = (s: Surface) => luminance(s.at(under, at));
          // the panes are one grey: within the light's small share of the smoke alone (over white the bone light is a
          // touch darker than white, over mid grey a touch lighter)
          const plain = luminance(glassOver(look.veils.page ? mix(SMOKE, under, look.veils.page) : under));
          for (const s of surfaces.filter((x) => x.level <= 2 && x.name !== "a bar"))
            if (Math.abs(L(s) - plain) > 0.03) problems.push(`${at} over ${name}: ${s.name} (${L(s).toFixed(4)}) is not the one grey (${plain.toFixed(4)})`);
          // over mid grey a control is a step up from every surface it sits on (over white the row's grey holds the
          // words instead: checked below)
          if (name === "mid grey")
            for (const c of controlLayers(look, true))
              for (const s of surfaces) {
                const on = luminance(over(c.ls, s.at(under, at), at));
                if (!(on >= L(s) + 1e-4)) problems.push(`${at} over ${name}: ${c.name} on ${s.name} (${on.toFixed(4)}) is not above it (${L(s).toFixed(4)})`);
              }
        }
      expect(problems, problems.join("\n")).toEqual([]);
    });
});

describe("every word stays readable at the brightest part of every surface", () => {
  const ink = (name: string) => hexToRgb(BASE.get(name)!);
  const busy: Rgb[] = [WHITE, [255, 255, 0], [0, 255, 255], [255, 0, 255], [255, 64, 64], [64, 255, 64], [80, 140, 255], [255, 200, 150], [128, 128, 128], BLACK];
  /** The lightest pixels each look can show behind its glass (each glass's filter dims and saturates them: surfacesOf,
   *  through every saturation). */
  const behind = (look: Look): Rgb[] => {
    if (look.kind === "colours") return [...stageSpots(look.colours ?? EMBER), ESPRESSO];
    // a picture or the desktop: anything, white the worst (the page veil, Frosted's frost, is laid by surfacesOf)
    return busy;
  };

  for (const look of LOOKS)
    it(look.name, () => {
      const low: string[] = [];
      const surfaces = surfacesOf(look);
      for (const under of behind(look))
        for (const sat of SATURATIONS)
          for (const s of surfaces)
            for (const at of ["top", "bottom"] as const) {
              const bg = s.at(under, at, sat);
              for (const i of s.inks) {
                const r = contrast(ink(i), bg);
                if (r < 4.5) low.push(`${s.name} at the ${at} over ${under.map(Math.round)} (saturate ${sat}): ${i} ${r.toFixed(2)}`);
              }
            }
      // Bars and sheets can have a cream card or the action under them (things scroll under a bar; a sheet opens over
      // the page): their words hold there too.
      for (const under of [CREAM, hexToRgb(BASE.get("--st-action")!), hexToRgb(BASE.get("--st-cream-2")!)])
        for (const sat of SATURATIONS)
          for (const s of surfaces.filter((x) => x.name === "a bar" || x.name === "a sheet"))
            for (const at of ["top", "bottom"] as const)
              for (const i of s.inks) {
                const r = contrast(ink(i), s.at(under, at, sat));
                if (r < 4.5) low.push(`${s.name} over ${under} (saturate ${sat}): ${i} ${r.toFixed(2)}`);
              }
      // A control's words on every surface it sits on (and loose on the page over a picture or the desktop), and over
      // the colours hovered too (the cream lift) wherever a control is held hovered.
      const words = ["--st-text-strong", "--st-text", "--st-text-soft"];
      const hovered = hoveredControl(look);
      for (const under of behind(look))
        for (const at of ["top", "bottom"] as const) {
          for (const sat of SATURATIONS)
            for (const s of surfaces) {
              for (const c of [...controlLayers(look, true), ...(hovered && s.hover !== false ? [{ name: "a glass control hovered", ls: hovered }] : [])]) {
                const bg = over(c.ls, s.at(under, at, sat), at);
                for (const i of words) if (contrast(ink(i), bg) < 4.5) low.push(`${c.name} on ${s.name} at the ${at} over ${under.map(Math.round)} (saturate ${sat}): ${i} ${contrast(ink(i), bg).toFixed(2)}`);
              }
            }
          if (look.kind !== "colours")
            for (const c of controlLayers(look, false)) {
              const bg = over(c.ls, look.veils.page ? mix(VEIL, under, look.veils.page) : under, at);
              for (const i of words) if (contrast(ink(i), bg) < 4.5) low.push(`${c.name} at the ${at} over ${under.map(Math.round)}: ${i} ${contrast(ink(i), bg).toFixed(2)}`);
            }
        }
      expect([...new Set(low)], [...new Set(low)].slice(0, 30).join("\n")).toEqual([]);
    });

  // (Rewritten for §63 G14: the card was the smoke divided by its level's light under that light; it is the one flat
  // smoke now, its light only in its top padding.)
  it("a card is the one grey smoke, flat under its words (§63 G14)", () => {
    const look = LOOKS[0]!;
    const card = surfacesOf(look).find((s) => s.name === "a card")!;
    const page = (u: Rgb) => (look.veils.page ? mix(SMOKE, u, look.veils.page) : u);
    for (const under of [WHITE, ESPRESSO, hexToRgb("#e2621f")]) {
      const a = card.at(under, "bottom");
      const b = mix(SMOKE, page(under), GLASS_SMOKE);
      for (let i = 0; i < 3; i++) expect(Math.abs(a[i]! - b[i]!)).toBeLessThan(0.75);
    }
    expect(INKS.ink).toBe(BASE.get("--st-text"));
  });
});

describe("a card inside other glass (glass.css .st-glass .st-glass)", () => {
  // Inside a card or a hero a card is one level up (--st-tint-raised), laid over its parent. Inside a sheet, a bar, a
  // tinted tile or a control (anywhere inside one) it is a plain card (--st-tint-card): its own measured veil over that
  // parent, so its words hold whatever the parent is. (A lift of light alone over a sheet would leave the muted words
  // under 4.5:1 over a white picture: 4.19 to 4.40.)
  const ink = (name: string) => hexToRgb(BASE.get(name)!);
  // (hints only ever sit in a field's well; on a row's grey, a card inside a card or a hero, the light words only: amber
  // and coral never sit on the lighter grey, §63 G14)
  const ROW_INKS = ["--st-text-strong", "--st-text", "--st-text-soft", "--st-mint-ink", "--st-sky-ink"];
  const busy: Rgb[] = [WHITE, [255, 255, 0], [0, 255, 255], [255, 0, 255], [255, 64, 64], [64, 255, 64], [80, 140, 255], [255, 200, 150], [128, 128, 128], BLACK];
  const behind = (look: Look): Rgb[] => (look.kind === "colours" ? [...stageSpots(look.colours ?? EMBER), ESPRESSO] : busy);
  type Nested = { name: string; parent: Surface; at: (under: Rgb, at: "top" | "bottom", sat?: number) => Rgb; raised: boolean };
  function nestedOf(look: Look): Nested[] {
    const env = envOf(look);
    const all = surfacesOf(look);
    const raised = layers("var(--st-tint-raised)", env);
    const plain = layers("var(--st-tint-card)", env);
    const inside = (name: string, parent: Surface, ls: Layer[], up: boolean): Nested => ({ name, parent, at: (b, at, sat) => over(ls, parent.at(b, at, sat), at), raised: up });
    const by = (n: string) => all.find((x) => x.name === n)!;
    return [
      inside("a card inside a card", by("a card"), raised, true),
      inside("a card inside a hero", by("a hero"), raised, true),
      inside("a card inside a sheet", by("a sheet"), plain, false),
      inside("a card inside a bar", by("a bar"), plain, false),
      ...all.filter((x) => x.name.startsWith("a tinted")).map((t) => inside(`a card inside ${t.name}`, t, plain, false)),
    ];
  }

  it("the rule: one level up inside a card or a hero, never inside a sheet, a bar, a tinted tile or a control", () => {
    const css = read("glass.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const NOT = ".st-glass--hero, .st-glass--bar, .st-glass--float, .st-glass--control, .st-glass--tinted";
    const sel = `.st-glass .st-glass:not(${NOT}, :is(.st-glass--bar, .st-glass--float, .st-glass--control, .st-glass--tinted) *)`;
    expect(css).toContain(`${sel} {`);
    // the only rule that lays --st-tint-raised
    expect(css.match(/var\(--st-tint-raised\)/g)).toHaveLength(1);
    // in the DOM: which glass is a raised card
    document.body.innerHTML = `
      <div class="st-glass" id="card"><div class="st-glass" data-want="1"></div><div><div class="st-glass" data-want="1"></div></div></div>
      <div class="st-glass st-glass--hero" id="hero"><div class="st-glass" data-want="1"></div><div class="st-glass st-glass--control" data-want="0"></div></div>
      <div class="st-glass st-glass--hero st-glass--float"><div class="st-glass" data-want="0"></div></div>
      <div class="st-glass"><div class="st-glass st-glass--float"><div class="st-glass" data-want="0"></div><div class="st-glass"><div class="st-glass" data-want="0"></div></div></div></div>
      <div class="st-glass st-glass--bar"><div class="st-glass st-glass--float"><div class="st-glass" data-want="0"></div></div></div>
      <div class="st-glass st-glass--tinted"><div class="st-glass" data-want="0"></div></div>
      <div class="st-glass" data-want="0"></div>`;
    for (const el of document.querySelectorAll<HTMLElement>("[data-want]")) expect(el.matches(sel), el.outerHTML).toBe(el.dataset.want === "1");
    document.body.innerHTML = "";
  });

  for (const look of LOOKS)
    it(`${look.name}: its words hold at 4.5:1 inside every parent, and inside a card or a hero it is a step up`, () => {
      const low: string[] = [];
      for (const n of nestedOf(look)) {
        for (const under of behind(look))
          for (const sat of SATURATIONS)
            for (const at of ["top", "bottom"] as const)
              for (const i of n.raised ? ROW_INKS : GLASS_INKS) {
                const r = contrast(ink(i), n.at(under, at, sat));
                if (r < 4.5) low.push(`${n.name} at the ${at} over ${under.map(Math.round)} (saturate ${sat}): ${i} ${r.toFixed(2)}`);
              }
        if (!n.raised) continue;
        // a step up from the parent it is laid over: over white by LIGHT_STEP on a picture or the desktop, brighter
        // anyhow (in solid glass over the colours a card inside the hero is the hero's own solid veil: never darker)
        const least = look.solid && look.kind === "colours" && n.parent.name === "a hero" ? -1e-4 : 1e-4;
        for (const [under, step] of [
          [ESPRESSO, least],
          [BLACK, least],
          // (over white the row's grey is a smaller step up: one grey glass, §63 G14; LIGHT_STEP was the old ladder's)
          ...(look.kind !== "colours" && !look.solid ? ([[WHITE, 1e-4]] as const) : []),
        ] as const)
          for (const at of ["top", "bottom"] as const) {
            const up = luminance(n.at(under, at));
            const down = luminance(n.parent.at(under, at));
            if (!(up >= down + step)) low.push(`${n.name} at the ${at} over ${under}: ${up.toFixed(4)} is not ${step} above ${n.parent.name} (${down.toFixed(4)})`);
          }
      }
      expect([...new Set(low)], [...new Set(low)].slice(0, 30).join("\n")).toEqual([]);
    });
});

describe("the glass classes and the screens' surfaces lay their level's light", () => {
  const body = (css: string, selector: string) => {
    const at = css.indexOf(`${selector} {`);
    expect(at, selector).toBeGreaterThanOrEqual(0);
    return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  };

  it("glass.css: each class on its level (fill, rim in its sheen, glow)", () => {
    const want: [string, string, string, string][] = [
      [".st-glass", "--st-tint-card", "--st-sheen", "--st-glow-2"],
      [".st-glass--hero", "--st-tint-hero", "--st-sheen-hero", "--st-glow-3"],
      [".st-glass--bar", "--st-tint-bar", "--st-sheen-raised", "--st-glow-3"],
      [".st-glass--float", "--st-tint-float", "--st-sheen-float", "--st-glow-5"],
      [".st-glass .st-glass:not(.st-glass--hero, .st-glass--bar, .st-glass--float, .st-glass--control, .st-glass--tinted, :is(.st-glass--bar, .st-glass--float, .st-glass--control, .st-glass--tinted) *)", "--st-tint-raised", "--st-sheen-raised", "--st-glow-3"],
      ['.stories-app:is([data-look="window"], [data-look="picture"]) .st-plate', "--st-tint-plate", "--st-sheen-panel", "--st-glow-1"],
    ];
    for (const [sel, fill, sheen, glow] of want) {
      const b = body(GLASS, sel);
      expect(b, sel).toMatch(new RegExp(`background: var\\(${fill}\\);`));
      expect(b, sel).toMatch(new RegExp(`box-shadow: var\\(${sheen}\\),`));
      expect(b, sel).toContain(`var(${glow})`);
    }
    // one grey glass (§63 G14): a tinted tile is the card's grey
    const tinted = body(GLASS, ".st-glass--tinted");
    expect(tinted).toMatch(/^\s*background:\s*var\(--st-tint-tinted\);/);
    expect(BASE.get("--st-tint-tinted")).toBe("var(--st-tint-card)");
    expect(body(GLASS, ".st-glass--tinted:where(:not(.st-glass--hero))")).toContain("var(--st-sheen-raised)");
    const control = body(GLASS, ".st-glass--control");
    expect(control).toContain("background-image: var(--st-light-4);");
    expect(control).toContain("box-shadow: var(--st-sheen-control), var(--st-glow-4);");
    expect(body(GLASS, ".st-glass--control:hover")).toContain("background-image: var(--st-light-4);");
  });

  it("the rail is a page panel (level 1); the phone tab bar a bar (level 3)", () => {
    const frame = read("st-frame.css");
    // §101 S13: the rail is drawn for the shell's rail and sidebar navs (data-st-nav), and the tablet's sheet is the same
    // rule; the same level-1 light is checked on it.
    const rail = body(frame, ".st-railsheet .st-rail");
    expect(rail).toContain("background: var(--st-tint-rail);");
    expect(rail).toContain("box-shadow: var(--st-sheen-panel), var(--st-depth-2), var(--st-glow-1);");
    expect(body(frame, ".st-tabbar")).toContain("box-shadow: var(--st-sheen-raised), var(--st-depth-3), var(--st-glow-3);");
  });

  it("the figures and buttons are controls (level 4): their light at the top, kept on hover, and their rim", () => {
    const figures = read("glass-figures.css");
    const parts = read("st-parts.css");
    for (const [css, sel] of [[figures, ".st-pill"], [figures, ".st-round-btn"], [parts, ".st-btn"]] as const) {
      const b = body(css, sel);
      expect(b, sel).toContain("background-image: var(--st-light-4);");
      expect(b, sel).toMatch(/box-shadow: var\(--st-sheen-control\)/);
    }
    for (const [css, sel] of [[figures, "a.st-pill:hover"], [figures, ".st-round-btn:hover"]] as const) expect(body(css, sel), sel).toContain("background-image: var(--st-light-4);");
  });

  it("every surface in the screens' own files that lays a glass veil lays its level's light over it, and gives the light its share", () => {
    const bad: string[] = [];
    for (const f of readdirSync(DIR).filter((n) => n.endsWith(".css") && n !== "glass-tokens.css")) {
      for (const m of read(f).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        for (const d of m[2]!.matchAll(/background(?:-image)?:\s*([^;]+);/g)) {
          const v = d[1]!;
          const veil = /var\(--st-veil-(card|tinted|hero|rail|bar|float|plate)\)/.exec(v);
          if (!veil) continue;
          // a fill of the glass veil: the level's light in front, the veil divided by what the light takes
          const level = { card: 2, tinted: 3, hero: 3, rail: 1, bar: 3, float: 5, plate: 1 }[veil[1] as "card"];
          if (!v.includes(`var(--st-light-${level})`) || !v.includes(`/ (1 - var(--st-elev-${level})`)) bad.push(`${f}: ${m[1]!.trim().slice(0, 90)}: ${v.slice(0, 90)}`);
        }
      }
    }
    expect(bad, bad.join("\n")).toEqual([]);
  });

  // (Rewritten for §63 G14: the tints were each level's light over its veil; they are the one flat grey under the thin
  // top light now, no per-level light under the words.)
  it("every tint is the one flat grey under the thin top light, no level's light under the words", () => {
    for (const t of ["--st-tint-card", "--st-tint-bar", "--st-tint-float"]) expect(BASE.get(t), t).toMatch(/^var\(--st-sheen-top\), /);
    expect(BASE.get("--st-tint-plate")).toMatch(/^var\(--st-sheen-plate\), /);
    for (const t of ["--st-tint-card", "--st-tint-bar", "--st-tint-float", "--st-tint-plate"]) expect(BASE.get(t), t).not.toMatch(/--st-light-[1235]|--st-shade-/);
    // one grey glass (§63 G14): the hero, the rail and a tinted tile are the card's; a card inside a card the row's grey
    for (const t of ["--st-tint-hero", "--st-tint-rail", "--st-tint-tinted"]) expect(BASE.get(t), t).toBe("var(--st-tint-card)");
    expect(BASE.get("--st-tint-raised")).toContain("var(--st-tint-row)");
  });
});

// Clips Funded's light look (CONTRACTS §115): the marked block at the end of its sheets and the light half of
// stories/look.ts. The older Stories tests keep holding the dark system (test/lightSplit.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { LIGHT_MARK } from "./lightSplit.ts";
import {
  AA,
  EMBER,
  LENS_ON,
  LIGHT,
  LIGHT_GREY,
  PRESETS,
  THEME_COLOUR,
  contrast,
  hexToRgb,
  lightPageVeil,
  lightStage,
  lookProps,
  mix,
  setStoriesLook,
  storiesLook,
  type Rgb,
} from "../src/stories/look.ts";
import { setStoriesPref } from "../src/stories/workspace.ts";

const sheet = (f: string) => readFileSync(join(import.meta.dirname, "..", "src", "stories", "styles", f), "utf8");
/** A sheet's light block, comments left out. */
const light = (f: string) => {
  const text = sheet(f);
  expect(text, f).toContain(LIGHT_MARK);
  return text.slice(text.indexOf(LIGHT_MARK)).replace(/\/\*[\s\S]*?\*\//g, "");
};
/** The tokens the light block sets on .stories-app. */
const tokens = new Map<string, string>();
for (const m of light("glass-tokens.css").matchAll(/(?:^|\n)\.stories-app \{([^}]*)\}/g))
  for (const d of m[1]!.split(";")) {
    const at = d.indexOf(":");
    if (at > 0) tokens.set(d.slice(0, at).trim(), d.slice(at + 1).trim());
  }
const colour = (name: string): Rgb => {
  const v = tokens.get(name) ?? "";
  expect(v, name).toMatch(/^#[0-9a-f]{3}([0-9a-f]{3})?$/i);
  return hexToRgb(v.length === 4 ? `#${[...v.slice(1)].map((c) => c + c).join("")}` : v);
};
const WHITE: Rgb = [255, 255, 255];
const BASE = hexToRgb(LIGHT[0]!);

beforeEach(() => localStorage.clear());

describe("the words", () => {
  it("are ink and helper grey that read on the page and on a card", () => {
    const card = mix(WHITE, BASE, 0.78);
    for (const name of ["--st-text", "--st-text-strong", "--st-text-soft", "--st-text-muted", "--st-text-amber", "--st-coral-ink", "--st-mint-ink", "--st-sky-ink"])
      for (const under of [BASE, card, WHITE]) expect(contrast(colour(name), under), `${name} on ${under.join()}`).toBeGreaterThanOrEqual(AA);
  });
  it("read on the blue accent, the black button and the pale blue of a chosen row", () => {
    expect(contrast(colour("--st-on-accent"), colour("--st-accent"))).toBeGreaterThanOrEqual(AA);
    expect(contrast(colour("--st-on-accent"), colour("--st-action"))).toBeGreaterThanOrEqual(AA);
    expect(contrast(colour("--st-on-cream"), colour("--st-cream-hover"))).toBeGreaterThanOrEqual(AA);
  });
  it("are set in Inter, as Clip Factory's", () => {
    for (const name of ["--st-font", "--st-font-display"]) expect(tokens.get(name), name).toMatch(/^"Inter Variable", Inter,/);
  });
});

describe("the page", () => {
  it("is Clip Factory's own pastel by default, and no band lies across the top", () => {
    expect(THEME_COLOUR).toBe(LIGHT[0]);
    expect(storiesLook().colours).toEqual([...LIGHT]);
    const props = lookProps(storiesLook(), "none");
    expect(props.style["--st-status-shade"]).toBe("none");
    expect(props.style["--st-veil-page"]).toBe("0");
    expect(props.style["--st-stage-c1"]).toBe(LIGHT[0]);
  });
  it("keeps helper grey readable on every preset and on any colours the owner picks", () => {
    for (const p of PRESETS) expect(lightPageVeil(p.colours), p.name).toBe(0);
    const own = [["#000000"], ["#ff0000", "#00ff00", "#0000ff"], ["#ffffff"], ["#1c130e", "#000000"], ["#fff000", "#00ffff", "#ff00ff"]];
    for (const colours of [...PRESETS.map((p) => [...p.colours]), ...own]) {
      const veil = lightPageVeil(colours);
      for (const glow of lightStage(colours).glows) expect(contrast(LIGHT_GREY, mix(WHITE, glow, veil)), colours.join()).toBeGreaterThanOrEqual(AA);
    }
  });
  it("draws no lens", () => {
    expect(LENS_ON).toBe(false);
  });
});

describe("the background setting keeps every choice", () => {
  it("gives someone on the old default the light page", () => {
    setStoriesPref("look.colours", [...EMBER]);
    expect(storiesLook().colours).toEqual([...LIGHT]);
  });
  it("keeps Ember once it is picked, and any colours of the owner's own", () => {
    setStoriesLook({ colours: [...EMBER] });
    expect(storiesLook().colours).toEqual([...EMBER]);
    localStorage.clear();
    setStoriesPref("look.colours", ["#2c8a86"]);
    expect(storiesLook().colours).toEqual(["#2c8a86"]);
  });
  it("keeps a picture and see-through", () => {
    for (const mode of ["picture", "see-through"] as const) {
      setStoriesLook({ mode });
      expect(storiesLook().mode).toBe(mode);
    }
  });
});

describe("the frame", () => {
  it("has a floating white phone bar with a word under every icon, and ink for the wordmark", () => {
    const frame = light("st-frame.css");
    expect(frame).toMatch(/\.st-tabbar__word \{[^}]*font-size: var\(--st-fs-min\);/);
    expect(frame).toMatch(/\.ws-wordmark\.ws-wordmark \{\s*color: var\(--st-text-strong\);/);
  });
  it("never changes the cursor", () => {
    for (const f of ["glass-tokens.css", "glass.css", "st-frame.css", "st-parts.css", "st-controls.css", "glass-figures.css", "sd-kit.css"]) expect(light(f), f).not.toMatch(/cursor\s*:/);
  });
});

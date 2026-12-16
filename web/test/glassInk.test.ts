import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AA, BONE, contrast, GLASS_ROW_LIFT, GLASS_ROW_SMOKE, GLASS_SELECTED_LIFT_MAX, GLASS_SMOKE, glassOver, hexToRgb, mix, rowOver, SMOKE, TEXT_TOKENS, WARN_INK, type Rgb } from "../src/lib/background.ts";
import { GLASS_SMOKE_FALLBACK, MIRROR_CSS } from "../src/lib/mirrorGlass.ts";
import { INK_TOKENS, INKS } from "../src/stories/look.ts";

// One grey glass (§63 G14, owner 2026-11-30, the Money pane: "please keep this and implement it for any other place,
// every single other place"). This file held the adaptive ink's tests (§63 G13: dark twins, a smoke ramp); that design
// is gone, and these assert the one that replaced it: one fixed grey smoke, the words always the light ink.

const WHITE: Rgb = [255, 255, 255];
const SRC = join(import.meta.dirname, "..", "src");
const read = (...p: string[]) => readFileSync(join(SRC, ...p), "utf8");
const sheets = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? sheets(p) : n.endsWith(".css") ? [p] : [];
  });

describe("the words never change colour", () => {
  it("no style sheet in either app has an adaptive-ink rule (data-ink, data-well, html[data-ws-ink])", () => {
    for (const f of sheets(SRC)) {
      const css = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(css, f).not.toMatch(/\[data-ink|\[data-well|data-ws-ink/);
    }
  });
  it("the engine writes no ink and no per-pane smoke", () => {
    const code = ["lib/mirrorGlass.ts", "app/useLiquidGlass.ts", "stories/glass/lens.ts"].map((f) => read(f)).join("\n");
    expect(code).not.toMatch(/dataset\.ink|data-ink|dataset\.well|data-ws-ink|dataset\.smoke|--lg-smoke|--lg-r\d|--ink-tone/);
    expect(code).not.toMatch(/glassSmoke/);
  });
  it("the text tokens have no dark twins any more", async () => {
    const bg = await import("../src/lib/background.ts");
    expect("DARK_TEXT_TOKENS" in bg).toBe(false);
    expect(Object.keys(WARN_INK)).toEqual(["light"]);
    const look = await import("../src/stories/look.ts");
    expect("DARK_INK_TOKENS" in look).toBe(false);
  });
});

describe("one grey smoke on every pane (the mirror's copy, WebKit and every GPU)", () => {
  it("MIRROR_CSS lays exactly one flat layer: --smoke-rgb at --glass-smoke, no ramp, no mask, no easing", () => {
    const after = /\.lg-mirrored>\.lg-mirror::after\{([^}]*)\}/.exec(MIRROR_CSS)?.[1] ?? "";
    expect(after).toMatch(/^background:rgb\(var\(--smoke-rgb,44 44 44\)\/var\(--glass-smoke,0?\.8\)\)!important;/);
    expect(after).not.toMatch(/gradient|transition|--lg-/);
    expect(after).toMatch(/mask:none!important/);
    expect(MIRROR_CSS).not.toMatch(/--lg-smoke|--lg-r\d|prefers-reduced-motion/);
    expect(GLASS_SMOKE_FALLBACK).toBe(GLASS_SMOKE);
  });
  it("tokens.css holds the same numbers (--glass-smoke, --glass-row-smoke, --glass-row-lift) and the neutral grey", () => {
    const tokens = read("styles", "tokens.css");
    const num = (name: string) => Number(new RegExp(`${name}:\\s*([\\d.]+)\\s*;`).exec(tokens)?.[1]);
    expect(num("--glass-smoke")).toBe(GLASS_SMOKE);
    expect(num("--glass-row-smoke")).toBe(GLASS_ROW_SMOKE);
    expect(num("--glass-row-lift")).toBe(GLASS_ROW_LIFT);
    expect(tokens).toMatch(/--smoke-rgb:\s*44 44 44;/);
    expect(SMOKE).toEqual([44, 44, 44]);
    // (tokens.css is in Clip Factory's bundle: no Clips Funded name there, ci.yml)
    expect(tokens).not.toMatch(/stories-app|--st-|\.st-[a-z]/);
  });
});

describe("AA over the brightest backdrop (pure white, text shadows left out)", () => {
  const cfInks = [...Object.values(TEXT_TOKENS), WARN_INK.light];
  // Clips Funded's word colours on glass; --st-text-muted (#eaddcb) is held to fields and wells (below).
  const cfundedInks = [...Object.values(INKS), ...Object.entries(INK_TOKENS).filter(([t]) => t !== "--st-text-muted").map(([, v]) => v)];
  it("every word colour of both apps on a pane at the one smoke", () => {
    for (const hex of [...cfInks, ...cfundedInks]) expect(contrast(hexToRgb(hex), glassOver(WHITE)), hex).toBeGreaterThanOrEqual(AA);
  });
  it("every word colour of both apps on a row inside a pane (slightly lighter grey glass)", () => {
    for (const hex of [...cfInks, ...cfundedInks]) expect(contrast(hexToRgb(hex), rowOver(WHITE)), hex).toBeGreaterThanOrEqual(AA);
  });
  it("a row is lighter than the pane, yet still grey glass", () => {
    const pane = glassOver([30, 30, 30]);
    const row = rowOver([30, 30, 30]);
    expect(row[0]).toBeGreaterThan(pane[0]);
    expect(Math.abs(row[0] - row[2])).toBeLessThan(6);
  });
  it("the selected pill and a hover (bone up to 0.15) keep AA for the cream words they carry", () => {
    for (const hex of [...Object.values(TEXT_TOKENS), INKS.ink!, INKS["ink-soft"]!, INK_TOKENS["--st-text-strong"]!]) expect(contrast(hexToRgb(hex), rowOver(WHITE, GLASS_SELECTED_LIFT_MAX)), hex).toBeGreaterThanOrEqual(AA);
    // (a good deal more bone and cream fails over white: the cap is real)
    expect(contrast(BONE, rowOver(WHITE, 0.24))).toBeLessThan(AA);
  });
  it("the one smoke is the least value that holds: 0.74 loses Clips Funded's amber on a row", () => {
    const amber = hexToRgb(INKS["sun-ink"]!);
    const row = (a: number) => mix(BONE, mix(SMOKE, mix(SMOKE, WHITE, a), GLASS_ROW_SMOKE), GLASS_ROW_LIFT);
    expect(contrast(amber, row(0.74))).toBeLessThan(AA);
    expect(contrast(amber, row(GLASS_SMOKE))).toBeGreaterThanOrEqual(AA);
  });
  it("hint and muted words keep AA in a field (--fill-field, deep smoke 0.6 over the pane)", () => {
    const field = mix([32, 32, 32], glassOver(WHITE), 0.6);
    for (const hex of ["#adadad", INK_TOKENS["--st-text-muted"]!]) expect(contrast(hexToRgb(hex), field), hex).toBeGreaterThanOrEqual(AA);
  });
});

// The reel look (CONTRACTS §100.1): accent and dimmed marks measured over the app's own stage and over a white picture
// through the one smoke (BUILD_PLAN P1 step 4). What fails falls back as the direction says.
describe("the reel look's accent and faint marks", () => {
  const STAGE = hexToRgb("#070a09");
  const VERMILION = hexToRgb("#e8392b");
  const tokens = read("styles", "tokens.css");
  const reel = read("styles", "reel.css");
  const alpha = (name: string) => Number(new RegExp(`${name}:\\s*rgb\\(var\\(--bone-rgb\\) / ([\\d.]+)\\);`).exec(tokens)?.[1]);
  it("tokens.css has the stage and the plate this measures", () => {
    expect(tokens).toMatch(/--stage:\s*#070a09;/);
    expect(tokens).toMatch(/--accent-plate:\s*rgb\(42 14 8 \/ 0\.92\);/);
  });
  it("the vermilion slate number is large text at 3:1 over the stage, and goes bone over a picture (1.76:1 there)", () => {
    expect(contrast(VERMILION, glassOver(STAGE))).toBeGreaterThanOrEqual(3);
    expect(contrast(VERMILION, glassOver(WHITE))).toBeLessThan(3);
    expect(reel).toMatch(/html:is\(\.see-through, \[data-backdrop="window"\], \[data-backdrop="picture"\], \[data-backdrop="colours"\]\) \.slate--accent \.slate__num \{\s*color: var\(--ink\);/);
  });
  it("--vermilion-light on the accent plate keeps AA over the stage and over white", () => {
    for (const under of [STAGE, WHITE]) expect(contrast(hexToRgb("#f07a6c"), mix([42, 14, 8], glassOver(under), 0.92))).toBeGreaterThanOrEqual(AA);
  });
  it("bone at 0.6 (a dimmed pick) falls under AA over white, so only the cover dims, never the words", () => {
    const pane = glassOver(WHITE);
    expect(contrast(mix(BONE, pane, 0.6), mix(rowOver(WHITE), pane, 0.6))).toBeLessThan(AA);
    expect(reel).toMatch(/\.pick-one__card\.is-dim \.pick-one__cover \{\s*opacity: 0\.6;/);
  });
  it("--dot-off and --bar-off are marks at 3:1 on a pane over the stage and over white (0.18 was 1.49:1)", () => {
    for (const name of ["--dot-off", "--bar-off"]) {
      const a = alpha(name);
      for (const under of [STAGE, WHITE]) expect(contrast(mix(BONE, glassOver(under), a), glassOver(under)), `${name} ${a}`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(mix(BONE, glassOver(WHITE), 0.18), glassOver(WHITE))).toBeLessThan(3);
  });
});

// Clip Factory Stories' shell on the liquid-glass contract (web/src/stories/styles/GLASS-CONTRACT.md), the shell's own
// choices that the foundation's checks do not cover:
// - inside a glass surface or a plate over a picture or the desktop, the shell's controls are the lighter grey glass of
//   a row (one grey glass, CONTRACTS §63 G14; the surface already carries the one smoke, a second made them dark holes).
//   Every such fill keeps its words at 4.5:1 over a white picture under the one grey pane, at rest, on hover and not
//   ready yet, and loose on the page too (there the lighter grey carries the pane's smoke itself);
// - StToggle draws the contract's orange toggle figure (.st-toggle), never disabled: aria-disabled and no change.
import { readFileSync } from "node:fs";
import { legacy } from "./lightSplit.ts";
import { join } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GLASS_SMOKE, SMOKE } from "../src/lib/background.ts";
import { contrast, hexToRgb, mix, WHITE, type Rgb } from "../src/stories/look.ts";
import { StToggle } from "../src/stories/ui.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The dark system's sheets (the light look's block is cut: test/storiesLightLook.test.ts holds it).
const styles = (file: string) => legacy(file, readFileSync(join(import.meta.dirname, "..", "src", "stories", "styles", file), "utf8"));
const TOKENS = styles("glass-tokens.css");
const SHELL = ["st-frame.css", "st-parts.css", "st-controls.css", "st-end.css"].map(styles).join("\n");

/** A token's value in glass-tokens.css (the first definition, on .stories-app). */
const token = (name: string): string => {
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(TOKENS);
  if (!m) throw new Error(`${name} is not in glass-tokens.css`);
  return m[1]!.replace(/\/\*.*$/, "").trim();
};
const hex = (name: string): Rgb => hexToRgb(token(name));

/** Every rule of the shell's files that only applies over a picture or the desktop, with the grey fill it lays there. */
function greyFillsOverPictures(): { selector: string; token: string }[] {
  const out: { selector: string; token: string }[] = [];
  const plain = SHELL.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1]!.trim();
    if (!selector.includes('[data-look="picture"]')) continue;
    for (const d of m[2]!.matchAll(/background(?:-color)?:\s*var\((--st-(?:cream|cream-hover|selected))\)/g)) out.push({ selector, token: d[1]! });
  }
  return out;
}

/** A token's value in a glass-tokens.css rule. */
const inRule = (selector: string, name: string): string => {
  const at = TOKENS.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no rule ${selector}`);
  const body = TOKENS.slice(at, TOKENS.indexOf("}", at));
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(body);
  if (!m) throw new Error(`${name} is not in ${selector}`);
  return m[1]!.trim();
};
const rgba = (v: string): { rgb: Rgb; a: number } => {
  const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(v);
  if (!m) throw new Error(`not rgba: ${v}`);
  return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a: Number(m[4]) };
};
const LOOSE = '.stories-app[data-look="window"],\n.stories-app[data-look="picture"]';
const INSIDE = '.stories-app:is([data-look="window"], [data-look="picture"]) :is(.st-glass:not(.st-glass--control), .st-plate)';

describe("the shell's controls inside glass over a picture or the desktop", () => {
  const fills = greyFillsOverPictures();
  const words = { text: hex("--st-text"), strong: hex("--st-text-strong"), soft: hex("--st-text-soft") };
  const pane = mix(SMOKE, WHITE, GLASS_SMOKE);

  it("are the lighter grey glass of a row there, never the smoke a second time", () => {
    const sel = fills.map((f) => f.selector).join("\n");
    for (const part of [".st-btn", ".st-needs__hide", ".st-tabs__tab", ".st-pick__opt", ".st-rail__item", ".st-more__item"]) expect(sel, part).toContain(part);
    // The rail's name and the quiet buttons light up on hover and grow no shape on the glass (owner, 2026-11-30, §63):
    // their hover paints no fill at all.
    const plain = SHELL.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of plain.matchAll(/([^{}]*\.(?:st-brand|st-btn--quiet):hover[^{}]*)\{([^}]*)\}/g)) if (!/data-look/.test(m[1]!)) expect(m[2], m[1]!.trim()).not.toMatch(/background/);
    expect(plain).not.toMatch(/\.st-brand:hover[^{}]*\{[^}]*background/);
    // No raw cream lift over a picture any more: every fill is the grey glass's token.
    expect(plain).not.toMatch(/\[data-look="picture"\][^{}]*\{[^}]*background(?:-color)?:\s*rgb\(var\(--st-cream-rgb\)/);
  });

  it("keep every word at 4.5:1 over a white picture or desktop, inside a pane and loose on the page", () => {
    for (const f of fills)
      for (const [where, rule, under] of [["inside a pane", INSIDE, pane], ["loose on the page", LOOSE, WHITE]] as const) {
        const fill = rgba(inRule(rule, f.token));
        const bg = mix(fill.rgb, under, fill.a);
        // Not ready yet (aria-disabled): the soft words; everything else the glass words.
        const inks = /disabled/.test(f.selector) ? [words.soft] : [words.text, words.strong];
        for (const ink of inks) expect(contrast(ink, bg), `${f.selector} (${f.token}) ${where}`).toBeGreaterThanOrEqual(4.5);
      }
  });

  it("leave the bright orange for the screen's one main action: Needs you's Fix it and Show me are the lighter grey", () => {
    const ui = readFileSync(join(import.meta.dirname, "..", "src", "stories", "ui.tsx"), "utf8");
    const needs = ui.slice(ui.indexOf("export function NeedsYouBar"), ui.indexOf("// ---------- The onboarding"));
    expect(needs).toContain('className="st-needs__go st-btn--cream"');
    expect(needs).not.toMatch(/\bmain\b(?=[^>]*st-needs__go)/);
    expect(SHELL).toMatch(/\.st-btn--cream\s*\{[^}]*background-color:\s*var\(--st-cream\)/);
  });
});

describe("StToggle: the orange toggle figure, never disabled", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("draws the figure's track and knob as a switch with its words", () => {
    const onChange = vi.fn();
    act(() => root.render(<StToggle checked={false} onChange={onChange} label="Post by itself" description="Every six hours." />));
    const sw = host.querySelector<HTMLButtonElement>('[role="switch"]')!;
    expect(sw.className).toBe("st-switch st-toggle");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(sw.querySelector(":scope > .st-toggle__track > .st-toggle__knob")).not.toBeNull();
    expect(sw.querySelector(".st-toggle__track")?.getAttribute("aria-hidden")).toBe("true");
    expect(document.getElementById(sw.getAttribute("aria-labelledby")!)?.textContent).toBe("Post by itself");
    expect(document.getElementById(sw.getAttribute("aria-describedby")!)?.textContent).toBe("Every six hours.");
    act(() => sw.click());
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("not available yet: aria-disabled, still a button that can be tapped (the deny sound), and nothing changes", () => {
    const onChange = vi.fn();
    act(() => root.render(<StToggle checked onChange={onChange} label="Post by itself" disabled />));
    const sw = host.querySelector<HTMLButtonElement>('[role="switch"]')!;
    expect(sw.disabled).toBe(false);
    expect(sw.getAttribute("aria-disabled")).toBe("true");
    expect(sw.getAttribute("aria-checked")).toBe("true");
    act(() => sw.click());
    expect(onChange).not.toHaveBeenCalled();
  });
});

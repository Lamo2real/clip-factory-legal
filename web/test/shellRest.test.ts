// Nothing loops unless it is live (docs/CONTRACTS.md §79 G7), on the shell: the Ask mark's dot breathes twice, then
// rests, and loops only while Ask thinks (AskMark `thinking`); Get the app's "tap here" glow breathes three times when
// its step comes into view; the sidebar's rail and the page's padding no longer transition a layout property (S1).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AskMark } from "../src/components/AskMark.tsx";

const STYLES = join(import.meta.dirname, "..", "src", "styles");
const sheet = (name: string) => readFileSync(join(STYLES, name), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (text: string, selector: string) => {
  const at = text.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return text.slice(at, text.indexOf("}", at));
};

describe("the shell rests", () => {
  it("the Ask mark's dot breathes twice, and loops only while Ask thinks", () => {
    const glide = sheet("glide.css");
    expect(rule(glide, ".ask-mark__dot")).toMatch(/animation:\s*ask-breathe [^;]* 2;/);
    expect(rule(glide, ".ask-mark.ask-mark--thinking .ask-mark__dot")).toMatch(/animation-iteration-count:\s*infinite/);
    expect(glide).toMatch(/\.reduce-motion :is\(\.ask-mark__dot, \.ask-mark\.ask-mark--thinking \.ask-mark__dot\) \{\s*animation: none;/);
    expect(renderToStaticMarkup(createElement(AskMark, { thinking: true }))).toContain("ask-mark ask-mark--thinking");
    expect(renderToStaticMarkup(createElement(AskMark))).not.toContain("ask-mark--thinking");
  });

  it("Get the app's tap-here glow breathes three times, only for a step in view", () => {
    const system = sheet("system.css");
    expect(rule(system, ".art__hit::after")).not.toMatch(/animation/);
    expect(rule(system, ".step.is-seen .art__hit::after")).toMatch(/animation:\s*art-pulse [^;]* 3;/);
    expect(system).not.toMatch(/art-pulse[^;]*infinite/);
  });

  it("the sidebar folds without a layout transition", () => {
    const layout = sheet("layout.css");
    expect(layout).not.toMatch(/transition:\s*(width|padding-left)\b/);
    expect(sheet("setup-todo.css")).not.toMatch(/transition:\s*left\b/);
  });

  it("the update bar's done fill fades a leaf layer in, never a gradient transition, and works without a glow", () => {
    const system = sheet("system.css");
    expect(rule(system, ".update-bar__fill")).not.toMatch(/box-shadow/);
    expect(rule(system, ".update-bar__fill::before")).toMatch(/transition:\s*opacity var\(--t-quick\) var\(--ease-settle\)/);
    expect(system).not.toMatch(/transition:\s*background\b/);
  });
});

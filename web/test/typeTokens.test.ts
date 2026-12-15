// Type, spacing and colour come from the tokens (docs/CONTRACTS.md §84): in the
// stylesheets this guard covers, every font size is a --fs-* token from tokens.css (or a size relative to its
// parent, in em, or inherit), with one exception: an input may say 1rem, so iOS never zooms it. The weights are on
// the scale (no 800, no 550), the old easing names are aliases of the motion family's, and the warn amber and the
// ended red are tokens.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const STYLES = join(import.meta.dirname, "..", "src", "styles");
const css = (name: string) => readFileSync(join(STYLES, name), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const GUARDED = ["screens.css", "settings.css", "setup.css", "help.css", "ask.css", "bank.css"];

/** Every innermost `selector { declarations }` of a file (rules inside @media and @container included). */
function rules(text: string): { selector: string; body: string }[] {
  return Array.from(text.matchAll(/([^{}]+)\{([^{}]*)\}/g)).map((m) => ({ selector: m[1]!.trim(), body: m[2]! }));
}

/** The size a `font` shorthand sets: the first part that is a length, a var() or a keyword size. */
function shorthandSize(value: string): string | null {
  if (/^(inherit|initial|unset)$/.test(value.trim())) return null;
  const m = /(var\(--[a-z0-9-]+\)|[\d.]+(?:rem|px|em|%))\s*(?:\/|\s)/.exec(value);
  return m ? m[1]! : value;
}

const okSize = (v: string, selector: string) =>
  /^var\(--fs-[a-z0-9-]+\)$/.test(v) ||
  /^[\d.]+em$/.test(v) ||
  v === "inherit" ||
  (v === "1rem" && /input|textarea|select|field/.test(selector));

describe("font sizes come from tokens.css", () => {
  it("no guarded stylesheet writes a literal font size", () => {
    const bad: string[] = [];
    for (const f of GUARDED)
      for (const { selector, body } of rules(css(f)))
        for (const d of body.split(";")) {
          const at = d.indexOf(":");
          if (at < 0) continue;
          const prop = d.slice(0, at).trim();
          const value = d.slice(at + 1).trim();
          const size = prop === "font-size" ? value : prop === "font" ? shorthandSize(value) : null;
          if (size !== null && !okSize(size, selector)) bad.push(`${f} ${selector}: ${prop}: ${value}`);
        }
    expect(bad).toEqual([]);
  });

  it("every --fs-* a guarded stylesheet names is defined in tokens.css", () => {
    const defined = new Set(Array.from(css("tokens.css").matchAll(/(--fs-[a-z0-9-]+):/g), (m) => m[1]!));
    const used = GUARDED.flatMap((f) => Array.from(css(f).matchAll(/var\((--fs-[a-z0-9-]+)\)/g), (m) => `${f} ${m[1]!}`));
    expect(used.filter((u) => !defined.has(u.split(" ")[1]!))).toEqual([]);
  });

  it("weights stay on the scale: never 800 or 550", () => {
    for (const f of GUARDED) expect(css(f).match(/font-weight:\s*(800|550)\b/g) ?? [], f).toEqual([]);
  });
});

describe("spacing, colour and motion tokens", () => {
  const tokens = css("tokens.css");
  const token = (name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(tokens)?.[1]?.trim();

  it("the old easing names are aliases of the motion family's", () => {
    expect(token("--ease-spring")).toBe("var(--ease-pop)");
    expect(token("--ease-settle")).toBe("var(--ease-out)");
  });

  it("amber is a token, and the days-left ring uses it and vermilion's rgb", () => {
    expect(token("--amber")).toBe("#f6c945");
    expect(token("--amber-rgb")).toBe("246 201 69");
    const bank = css("bank.css");
    expect(bank).not.toMatch(/#f6c945|246 201 69|232 57 43/i);
    expect(bank).toMatch(/\.ring\.bank-ring\.is-warn \.ring__fill \{\s*stroke: var\(--amber\);/);
    expect(bank).toMatch(/\.ring\.bank-ring\.is-ended \.ring__track \{\s*stroke: rgb\(var\(--vermilion-rgb\) \/ 0\.55\);/);
  });

  it("Home's tiles pad by S1 and the hero's gap is the page gap", () => {
    const screens = css("screens.css");
    const settings = css("settings.css");
    expect(screens).toMatch(/\.hero \{[^}]*gap: var\(--s16\);/);
    expect(screens).toMatch(/\.hits-tile__body \{[^}]*padding: var\(--s1\);/);
    expect(settings).toMatch(/\.money-tile__body \{[^}]*padding: var\(--s1\);/);
    expect(settings).toMatch(/\.followers-tile__body \{[^}]*padding: var\(--s1\);/);
  });

  it('the money goal\'s "or" is lowercase at 650, and the Live pill and Ask\'s Sources title have no tracking', () => {
    const or = /\.money-goal__or \{([^}]*)\}/.exec(css("settings.css"))![1]!;
    expect(or).toMatch(/font-weight: 650;/);
    expect(or).not.toMatch(/text-transform|letter-spacing/);
    expect(css("settings.css")).toMatch(/\.follow-live \.pill--vermilion \{[^}]*letter-spacing: 0;/);
    expect(css("ask.css")).toMatch(/\.ask-sources__title \{[^}]*letter-spacing: 0;/);
  });
});

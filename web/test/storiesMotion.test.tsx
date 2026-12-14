// Clips Funded's part of one motion system (CONTRACTS §79, C1 to C10): numbers that count, the friendly no, one leave
// and the neighbours closing the gap by transform, one press, words that change in place, all on its own tokens and
// calm under both switches.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Count, Stepper } from "../src/stories/glass/index.ts";
import { roundLike, stLeaveEl, stWiggle, useStLeave } from "../src/stories/motion.ts";
import { splitLead } from "../src/stories/ui.tsx";
import { Tag } from "../src/stories/studio/kit.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DIR = join(import.meta.dirname, "..", "src", "stories", "styles");
const css = (f: string) => readFileSync(join(DIR, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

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
  document.documentElement.classList.remove("reduce-motion");
  vi.useRealTimers();
});

describe("numbers that count (C1)", () => {
  it("show their value at once where nothing can watch them come on screen (a test, an old browser)", () => {
    act(() => root.render(<Count value={1234} />));
    expect(host.textContent).toBe("1,234");
    act(() => root.render(<Count value={1240} />));
    expect(host.textContent).toBe("1,240");
  });

  it("count with as many decimals as the value has", () => {
    expect(roundLike(3.333333, 4)).toBe(3);
    expect(roundLike(2.46, 4.5)).toBe(2.5);
    expect(roundLike(9.9, 10)).toBe(10);
  });
});

describe("the friendly no (C5)", () => {
  it("a Stepper at its end wiggles its value once and still says no through onLimit", () => {
    const limit = vi.fn();
    act(() => root.render(<Stepper value={3} min={1} max={3} label="Scenes" onChange={() => undefined} onLimit={limit} />));
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="More: Scenes"]')!.click());
    expect(limit).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".st-stepper__value")!.classList.contains("st-wiggle")).toBe(true);
  });

  it("does nothing under calm motion", () => {
    document.documentElement.classList.add("reduce-motion");
    const el = document.createElement("button");
    stWiggle(el);
    expect(el.classList.contains("st-wiggle")).toBe(false);
  });

  it("st-wiggle is one ±3 px wiggle on --st-dur-wiggle, named st-…", () => {
    const parts = css("st-parts.css");
    expect(parts).toMatch(/\.stories-app \.st-wiggle \{\s*animation: st-wiggle var\(--st-dur-wiggle\) var\(--ease-move\);/);
    expect(parts).toMatch(/@keyframes st-wiggle \{[^@]*translateX\(-3px\)[^@]*translateX\(3px\)/);
    expect(parts).not.toMatch(/\.st-wiggle[^{]*\{[^}]*infinite/);
  });
});

describe("one leave (C2)", () => {
  function List({ onGone }: { onGone: (k: string) => void }) {
    const { leaveClass, leave } = useStLeave<string>();
    return (
      <ul>
        {["a", "b"].map((k) => (
          <li key={k} className={`row${leaveClass(k)}`}>
            <button type="button" onClick={() => leave(k, () => onGone(k))}>
              {k}
            </button>
          </li>
        ))}
      </ul>
    );
  }

  it("takes the item away at once where the page cannot animate (no Web Animations), so nothing waits", () => {
    const gone = vi.fn();
    act(() => root.render(<List onGone={gone} />));
    act(() => host.querySelector("button")!.click());
    expect(gone).toHaveBeenCalledWith("a");
  });

  it("plays .st-leave for its length, then takes it away, where the page can animate", () => {
    vi.useFakeTimers();
    const animate = vi.fn();
    const had = Object.getOwnPropertyDescriptor(Element.prototype, "animate");
    Object.defineProperty(Element.prototype, "animate", { value: animate, configurable: true });
    try {
      const gone = vi.fn();
      act(() => root.render(<List onGone={gone} />));
      act(() => host.querySelector("button")!.click());
      expect(gone).not.toHaveBeenCalled();
      expect(host.querySelector("li")!.className).toBe("row st-leave");
      act(() => vi.advanceTimersByTime(420));
      expect(gone).toHaveBeenCalledWith("a");
    } finally {
      if (had) Object.defineProperty(Element.prototype, "animate", had);
      else delete (Element.prototype as { animate?: unknown }).animate;
    }
  });

  it("one element's leave resolves at once under calm motion", async () => {
    document.documentElement.classList.add("reduce-motion");
    const el = document.createElement("section");
    await stLeaveEl(el);
    expect(el.classList.contains("st-leave")).toBe(false);
  });

  it(".st-leave fades, rises 4 px and shrinks to 0.98 on Clips Funded's tokens, with an end state under both calm switches", () => {
    const parts = css("st-parts.css");
    expect(parts).toMatch(/\.stories-app \.st-leave \{\s*pointer-events: none;\s*animation: st-leave var\(--st-dur-enter\) var\(--st-ease-out\) forwards;/);
    expect(parts).toMatch(/@keyframes st-leave \{\s*to \{\s*opacity: 0;\s*transform: translateY\(-4px\) scale\(0\.98\);/);
    expect(parts).toMatch(/\.reduce-motion \.stories-app :is\(\.st-leave, \.st-swap, \.st-wiggle\) \{\s*animation: none !important;\s*transform: none;/);
    expect(parts).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.stories-app :is\(\.st-leave, \.st-swap, \.st-wiggle\)/);
  });
});

describe("one press (C4)", () => {
  it("every Clips Funded button goes down to 0.97 and springs back on its release", () => {
    const parts = css("st-parts.css");
    expect(parts).toMatch(/\.st-btn \{[^}]*transform var\(--st-dur-glide\) var\(--st-ease-spring\);/);
    expect(parts).toMatch(/\.st-btn:active \{\s*transform: scale\(0\.97\);[^}]*transform var\(--st-dur-tap\) var\(--ease-move\);/);
  });

  it("no press is deeper than 0.97 and no hover grows past 1.05 (the run's cover does not grow at all)", () => {
    for (const f of readdirSync(DIR).filter((n) => n.endsWith(".css") && !n.startsWith("glass"))) {
      const text = css(f).replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
      for (const m of text.matchAll(/([^{}]+):active[^{]*\{([^}]*)\}/g)) {
        const s = /scale\((0\.\d+)\)/.exec(m[2]!);
        if (s) expect(Number(s[1]), `${f}: ${m[1]!.trim()}`).toBeGreaterThanOrEqual(0.97);
      }
      for (const m of text.matchAll(/([^{}]+):hover[^{]*\{([^}]*)\}/g)) {
        const s = /scale\((1\.\d+)\)/.exec(m[2]!);
        if (s) expect(Number(s[1]), `${f}: ${m[1]!.trim()}`).toBeLessThanOrEqual(1.05);
      }
    }
    expect(css("sd-production.css")).not.toMatch(/\.st-s-run__cover:hover/);
  });
});

describe("words that change in place (C6)", () => {
  it("a Tag's first words just show; new words come in a keyed .st-swap", () => {
    act(() => root.render(<Tag tone="sky">Being made</Tag>));
    expect(host.querySelector(".st-swap")).toBeNull();
    expect(host.textContent).toBe("Being made");
    act(() => root.render(<Tag tone="mint">Ready to watch</Tag>));
    expect(host.querySelector(".st-s-tag .st-swap")?.textContent).toBe("Ready to watch");
  });
});

describe("the Needs you bar in one line (C7)", () => {
  it("splits what is wrong (and which account) from how to fix it", () => {
    expect(splitLead("This TikTok account (Clips Funded) needs connecting again. Open Social accounts, then tap Try again.")).toEqual({
      lead: "This TikTok account (Clips Funded) needs connecting again.",
      rest: "Open Social accounts, then tap Try again.",
    });
    expect(splitLead("“Bike lights” needs a check before you can approve it.")).toEqual({ lead: "“Bike lights” needs a check before you can approve it.", rest: "" });
  });
});

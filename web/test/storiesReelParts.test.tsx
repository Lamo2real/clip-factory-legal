// Clips Funded's reel parts (docs/CONTRACTS.md §101, styles/GLASS-CONTRACT.md "The reel parts"): each part's roles and
// labels, calm motion showing the end state at once, the count's 750 ms ease and its once-a-session first count, the
// build-in's cap and its stillness on a render with the same items, the pick's keys, and the measured contrast of the
// new colours on Clips Funded's one grey glass. The twins of Clip Factory's reel parts: nothing imported from them.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BuildIn, CountStat, IconTile, IsoSlab, PickOne, SlateHeader, Stamp, StepDots, Tag, easeCount, stepDotsLabel } from "../src/stories/glass/reel/index.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const STYLES = join(import.meta.dirname, "..", "src", "stories", "styles");
const REEL = join(import.meta.dirname, "..", "src", "stories", "glass", "reel");
const css = (f: string) => readFileSync(join(STYLES, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  sessionStorage.clear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.documentElement.classList.remove("reduce-motion");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const render = (el: React.ReactNode) => act(() => root.render(el));
const $ = (s: string) => host.querySelector(s);
const $$ = (s: string) => Array.from(host.querySelectorAll(s));

describe("StepDots", () => {
  it("is one picture with its words: role img and the step in its label, done, now and the rest", () => {
    render(<StepDots steps={11} at={3} label="Connect Instagram" of="Setup" />);
    const dots = $(".st-reel-dots")!;
    expect(dots.getAttribute("role")).toBe("img");
    expect(dots.getAttribute("aria-label")).toBe("Setup, step 3 of 11: Connect Instagram");
    expect($$(".st-reel-dot").map((d) => d.getAttribute("data-state"))).toEqual(["done", "done", "now", ...Array(8).fill("off")]);
  });

  it("shows each step's own state when the steps were done out of order (steps 5 and 8 done, step 1 next)", () => {
    const done = Array.from({ length: 11 }, (_, i) => i === 4 || i === 7);
    render(<StepDots steps={11} at={1} done={done} label="Set up the AI" of="Setup" />);
    expect($(".st-reel-dots")!.getAttribute("aria-label")).toBe("Setup, step 1 of 11: Set up the AI");
    expect($$(".st-reel-dot").map((d) => d.getAttribute("data-state"))).toEqual(["now", "off", "off", "off", "done", "off", "off", "done", "off", "off", "off"]);
  });

  it("says when every step is done and when one stopped", () => {
    expect(stepDotsLabel(6, 7, "Post", "Making")).toBe("Making: every step done");
    render(<StepDots steps={6} at={4} label="Animate" failed />);
    expect($(".st-reel-dots")!.getAttribute("aria-label")).toBe("Step 4 of 6: Animate (it stopped)");
    expect($(".st-reel-dot--fail")).not.toBeNull();
  });
});

describe("SlateHeader", () => {
  it("shows 03/11 for sight only (the dots read the step) and its title as a heading", () => {
    render(<SlateHeader steps={11} at={3} of="Setup" title="Connect Instagram" caption="Clips Funded's own account" icon={<svg />} />);
    expect($(".st-reel-slate__num")!.getAttribute("aria-hidden")).toBe("true");
    expect($(".st-reel-slate__num")!.textContent).toBe("03/11");
    expect($("h2")!.textContent).toBe("Connect Instagram");
    expect($(".st-reel-dots")!.getAttribute("aria-label")).toBe("Setup, step 3 of 11: Connect Instagram");
    expect($(".st-reel-tile--44")).not.toBeNull();
  });

  it("has a row form: the small dots and 04/06 on one line, then the title and one status word", () => {
    render(<SlateHeader row steps={6} at={4} title="When the car floats" stepName="Animating" status="Working" level={3} />);
    expect($(".st-reel-dots--sm")).not.toBeNull();
    expect($(".st-reel-slate__step")!.textContent).toBe("04/06");
    expect($("h3")!.textContent).toBe("When the car floats");
    expect(host.textContent).toContain("Working");
  });
});

describe("CountStat", () => {
  it("hides the moving figure and gives readers the final value once", () => {
    render(<CountStat label="Views" value={18600} format={(n) => `${(n / 1000).toFixed(1)}K`} spoken="18,600" change={{ text: "+2.1K vs last week", dir: "up" }} />);
    expect($(".st-reel-stat__fig")!.getAttribute("aria-hidden")).toBe("true");
    expect($(".st-reel-stat__fig")!.textContent).toBe("18.6K");
    expect($(".sr-only")!.textContent).toBe("Views: 18,600");
    expect($(".st-reel-stat__mark--up")!.getAttribute("aria-hidden")).toBe("true");
  });

  describe("the first count", () => {
    let frames: FrameRequestCallback[];
    let now: number;
    let seen: (() => void) | null;
    beforeEach(() => {
      frames = [];
      now = 0;
      seen = null;
      vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
      vi.stubGlobal("cancelAnimationFrame", () => undefined);
      vi.spyOn(performance, "now").mockImplementation(() => now);
      vi.stubGlobal(
        "IntersectionObserver",
        class {
          constructor(private cb: IntersectionObserverCallback) {}
          observe() {
            seen = () => this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
          }
          disconnect() {}
        },
      );
    });
    const frame = (at: number) =>
      act(() => {
        now = at;
        const run = frames.splice(0);
        for (const f of run) f(at);
      });

    it("counts from 0 once it is seen, dim at the start, on the reel's ease-out quart, and lands exactly at 750 ms", () => {
      render(<CountStat label="Made" value={14} />);
      expect($(".st-reel-stat__fig")!.textContent).toBe("0");
      expect($(".st-reel-stat__fig--from")).not.toBeNull();
      act(() => seen!());
      frame(375);
      expect(Number($(".st-reel-stat__fig")!.textContent)).toBe(Math.round(14 * easeCount(0.5)));
      frame(750);
      expect($(".st-reel-stat__fig")!.textContent).toBe("14");
      expect(frames).toHaveLength(0);
      expect(easeCount(1)).toBe(1);
    });

    it("counts once a session: the same stat on its next mount shows its value at once", () => {
      render(<CountStat label="Made" value={14} />);
      act(() => seen!());
      frame(750);
      act(() => root.unmount());
      root = createRoot(host);
      render(<CountStat label="Made" value={14} />);
      expect($(".st-reel-stat__fig")!.textContent).toBe("14");
      expect($(".st-reel-stat__fig--from")).toBeNull();
    });

    it("calm motion: the final value at once, no count", () => {
      document.documentElement.classList.add("reduce-motion");
      render(<CountStat label="Posted" value={9} />);
      expect($(".st-reel-stat__fig")!.textContent).toBe("9");
      expect($(".st-reel-stat__fig--from")).toBeNull();
      expect(frames).toHaveLength(0);
    });
  });
});

describe("IconTile, Tag and Stamp", () => {
  it("a tile is hidden when the words beside it say it, and a picture when it carries its own meaning", () => {
    render(
      <>
        <IconTile size={28}>
          <svg />
        </IconTile>
        <IconTile size={96} label="TikTok">
          <svg />
        </IconTile>
      </>,
    );
    const [plain, named] = $$(".st-reel-tile");
    expect(plain!.getAttribute("aria-hidden")).toBe("true");
    expect(plain!.className).toContain("st-reel-tile--28");
    expect(named!.getAttribute("role")).toBe("img");
    expect(named!.getAttribute("aria-label")).toBe("TikTok");
  });

  it("a tag is plain words, never a button; the accent tag says its meaning in words", () => {
    render(<Tag accent>9/10</Tag>);
    const tag = $(".st-reel-tag--accent")!;
    expect(tag.tagName).toBe("SPAN");
    expect(tag.getAttribute("role")).toBeNull();
    expect(tag.textContent).toBe("9/10");
  });

  it("the stamp is hidden from readers (the toast says it), has no exclamation mark and goes when the celebration ends", () => {
    vi.useFakeTimers();
    const done = vi.fn();
    render(<Stamp word="POSTED" onDone={done} />);
    const stamp = $(".st-reel-stamp")!;
    expect(stamp.getAttribute("aria-hidden")).toBe("true");
    expect(stamp.textContent).toBe("POSTED");
    expect(stamp.textContent).not.toContain("!");
    act(() => vi.advanceTimersByTime(1399));
    expect(done).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(done).toHaveBeenCalledTimes(1);
  });
});

describe("BuildIn", () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => <div key={`k${i}`}>{i}</div>);
  const places = () => $$(".st-reel-build > *").map((el) => (el.classList.contains("st-reel-arrive") ? (el as HTMLElement).style.getPropertyValue("--i") : "-"));

  it("plays the first load in a wave capped at 8: the 8th and every one after it arrive together", () => {
    render(<BuildIn>{items(11)}</BuildIn>);
    expect(places()).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "7", "7", "7"]);
  });

  it("does nothing on a render with the same items, and a live item arrives alone", () => {
    render(<BuildIn play={false}>{items(3)}</BuildIn>);
    expect(places()).toEqual(["-", "-", "-"]);
    render(<BuildIn play={false}>{items(3)}</BuildIn>);
    expect(places()).toEqual(["-", "-", "-"]);
    render(<BuildIn play={false}>{items(4)}</BuildIn>);
    expect(places()).toEqual(["-", "-", "-", "0"]);
  });

  it("keeps an arrived item's place, so a later render never replays or cuts it", () => {
    render(<BuildIn>{items(2)}</BuildIn>);
    render(<BuildIn>{items(2)}</BuildIn>);
    expect(places()).toEqual(["0", "1"]);
  });

  it("a hero paces 120 ms, a recap arrives all at once", () => {
    render(<BuildIn pace="hero">{items(2)}</BuildIn>);
    expect(($(".st-reel-build") as HTMLElement).style.getPropertyValue("--st-stagger")).toBe("var(--st-stagger-hero)");
    render(<BuildIn pace="recap">{items(2)}</BuildIn>);
    expect(($(".st-reel-build") as HTMLElement).style.getPropertyValue("--st-stagger")).toBe("0ms");
  });
});

describe("PickOne", () => {
  const opts = [
    { value: "ava", label: "Ava", children: <span className="st-reel-pick__cover">A</span> },
    { value: "bo", label: "Bo", children: <span className="st-reel-pick__cover">B</span> },
    { value: "cy", label: "Cy", children: <span className="st-reel-pick__cover">C</span> },
  ] as const;

  it("pick one is a radiogroup with one Tab stop; the arrow keys move and choose, round the ends", () => {
    let value: string | null = "ava";
    const onChange = vi.fn((v: string) => (value = v));
    const draw = () => render(<PickOne label="Pick a character" options={opts} value={value as "ava" | "bo" | "cy" | null} onChange={onChange} />);
    draw();
    expect($(".st-reel-pick")!.getAttribute("role")).toBe("radiogroup");
    const radios = () => $$('[role="radio"]') as HTMLButtonElement[];
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    expect(radios()[0]!.getAttribute("aria-checked")).toBe("true");
    act(() => radios()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })));
    expect(onChange).toHaveBeenLastCalledWith("cy");
    draw();
    expect(radios()[2]!.getAttribute("aria-checked")).toBe("true");
    expect(radios().map((r) => r.tabIndex)).toEqual([-1, -1, 0]);
  });

  it("a pick lifts the chosen card, puts its accent dot and flashes its glow once; the others' covers dim, never their words", () => {
    let value: "ava" | "bo" | "cy" | null = null;
    const draw = () => render(<PickOne label="Pick a character" options={opts} value={value} onChange={(v) => (value = v)} />);
    draw();
    expect($(".st-reel-pick--picked")).toBeNull();
    act(() => ($$('[role="radio"]')[1] as HTMLButtonElement).click());
    draw();
    expect($(".st-reel-pick--picked")).not.toBeNull();
    const chosen = $$('[role="radio"]')[1]!;
    expect(chosen.querySelector(".st-reel-pick__dot")?.getAttribute("aria-hidden")).toBe("true");
    expect(chosen.querySelector(".st-reel-pick__flash")).not.toBeNull();
    expect($$(".st-reel-pick__flash")).toHaveLength(1);
    // Only the cover dims (st-reel.css); a word at 0.6 over a white picture would fall under AA.
    expect(css("st-reel.css")).toMatch(/\.st-reel-pick--picked \.st-reel-pick__opt\[aria-checked="false"\] \.st-reel-pick__cover \{\s*opacity: 0\.6;/);
    expect(css("st-reel.css")).not.toMatch(/\.st-reel-pick__opt\[aria-checked="false"\] \{[^}]*opacity/);
  });

  it("pick any is a group of checkboxes (Upload to): Space and Enter toggle as buttons do, the arrows only move", () => {
    let value: ("ava" | "bo" | "cy")[] = ["ava"];
    const onChange = vi.fn((v: ("ava" | "bo" | "cy")[]) => (value = v));
    const draw = () => render(<PickOne mode="any" label="Upload to" options={opts} value={value} onChange={onChange} />);
    draw();
    expect($(".st-reel-pick")!.getAttribute("role")).toBe("group");
    const boxes = () => $$('[role="checkbox"]') as HTMLButtonElement[];
    expect(boxes().map((b) => b.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    act(() => boxes()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(boxes()[1]);
    act(() => boxes()[1]!.click());
    expect(onChange).toHaveBeenLastCalledWith(["ava", "bo"]);
    draw();
    expect(boxes().map((b) => b.getAttribute("aria-checked"))).toEqual(["true", "true", "false"]);
    expect($(".st-reel-pick--picked")).toBeNull();
  });
});

describe("IsoSlab", () => {
  it("is one picture with its words, busy only while loading, a tick when done", () => {
    render(<IsoSlab />);
    expect($("svg")!.getAttribute("role")).toBe("img");
    expect($("svg")!.getAttribute("aria-label")).toBe("Script, scenes, video");
    expect($("svg")!.getAttribute("aria-busy")).toBeNull();
    render(<IsoSlab state="loading" />);
    expect($("svg")!.getAttribute("aria-busy")).toBe("true");
    expect($("svg")!.getAttribute("aria-label")).toBe("Making your video");
    render(<IsoSlab state="done" />);
    expect($("svg")!.getAttribute("aria-busy")).toBeNull();
    expect($(".st-reel-slab__tick")).not.toBeNull();
  });
});

describe("st-reel.css and the tokens", () => {
  const reel = css("st-reel.css");
  const tokens = css("glass-tokens.css");

  it("moves only transform, opacity, colour and stroke-dashoffset (§79 M3), with the keyframes named st-…", () => {
    for (const m of reel.matchAll(/@keyframes\s+([a-z0-9-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)) {
      expect(m[1]).toMatch(/^st-reel-/);
      for (const p of m[2]!.matchAll(/([a-z-]+)\s*:/g)) expect(["opacity", "transform", "stroke-dashoffset"], `${m[1]}: ${p[1]}`).toContain(p[1]);
    }
    for (const m of reel.matchAll(/transition:\s*([^;]+);/g)) for (const part of m[1]!.split(",")) expect(["background-color", "opacity", "transform", "fill"], m[0]).toContain(part.trim().split(/\s+/)[0]);
  });

  it("loops only the slab's sweep, and only while it is loading", () => {
    const loops = [...reel.matchAll(/([^{}]+)\{[^}]*animation:[^;]*infinite[^;]*;/g)].map((m) => m[1]!.trim());
    expect(loops).toEqual([".st-reel-slab--loading .st-reel-slab__sweep"]);
  });

  it("calm motion (the device and Clips Funded's own switch) sets every reel duration and stagger to 0", () => {
    const names = ["--st-dur-pop", "--st-dur-arrive", "--st-dur-count", "--st-dur-flash-hold", "--st-dur-fade", "--st-dur-sweep", "--st-stagger-list", "--st-stagger-hero"];
    const media = /@media \(prefers-reduced-motion: reduce\) \{\s*\.stories-app \{([^}]*)\}/.exec(tokens)![1]!;
    const own = /\.reduce-motion \.stories-app \{([^}]*)\}/.exec(tokens)![1]!;
    for (const n of names) {
      expect(media, n).toContain(`${n}: 0ms;`);
      expect(own, n).toContain(`${n}: 0ms;`);
    }
  });

  it("figures use the one mono token with tabular lining figures, falling back to Clips Funded's own faces", () => {
    expect(tokens).toMatch(/--st-font-num: "JetBrains Mono Variable", "JetBrains Mono", "Fraunces", "Iowan Old Style", Georgia, serif;/);
    expect(tokens).toMatch(/--st-num-figures: tabular-nums lining-nums;/);
    // Every mono rule sets the figures (the stamp's one word has none).
    for (const m of reel.matchAll(/([^{}]+)\{([^}]*var\(--st-font-num\)[^}]*)\}/g)) if (m[1]!.trim() !== ".st-reel-stamp") expect(m[2], m[1]!.trim()).toMatch(/font-variant-numeric: var\(--st-num-figures\);/);
    // Titles and body text never take the mono face.
    expect(reel).toMatch(/\.st-reel-slate__title \{[^}]*var\(--st-font\);/);
  });

  it("the reel's captions keep Clips Funded's own text floor", () => {
    expect(tokens).toMatch(/--st-fs-cap: var\(--st-fs-min\);/);
    expect(tokens).toMatch(/--st-fs-tab: var\(--st-fs-min\);/);
  });

  it("the stamp is a plate and its word: no border and no ring, in any state", () => {
    const stamp = /\.st-reel-stamp \{([^}]*)\}/.exec(reel)![1]!;
    expect(stamp).not.toMatch(/border(?!-radius)|outline|inset/);
  });

  it("the parts import nothing of Clip Factory's reel parts (the apps stay apart, ADR-76)", () => {
    for (const f of readdirSync(REEL)) expect(readFileSync(join(REEL, f), "utf8"), f).not.toMatch(/components\/|from "\.\.\/\.\.\/\.\.\//);
  });

  describe("contrast on the one grey glass (measured with straight sRGB compositing)", () => {
    type Rgb = [number, number, number];
    const lum = ([r, g, b]: Rgb) => {
      const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a: Rgb, b: Rgb) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
      return (x + 0.05) / (y + 0.05);
    };
    const over = (top: Rgb, a: number, under: Rgb): Rgb => top.map((c, i) => c * a + under[i]! * (1 - a)) as Rgb;
    const tokenRgba = (name: string): [Rgb, number] => {
      const v = new RegExp(`${name}: ([^;]+);`).exec(tokens)![1]!;
      const m = /rgb\(var\(--st-cream-rgb\) \/ ([\d.]+)\)/.exec(v);
      if (m) return [[239, 231, 218], Number(m[1])];
      const n = /rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)/.exec(v)!;
      return [[Number(n[1]), Number(n[2]), Number(n[3])], Number(n[4])];
    };
    const hex = (name: string): Rgb => {
      const h = new RegExp(`${name}: #([0-9a-f]{6});`).exec(tokens)![1]!;
      return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
    };
    const smoke: Rgb = [44, 44, 44];
    const glassOnStage = over(smoke, 0.8, hex("--st-stage"));
    const glassOnWhite = over(smoke, 0.8, [255, 255, 255]);

    it("a step not reached reaches 3:1 as a mark on the glass over the stage", () => {
      const [rgb, a] = tokenRgba("--st-dot-off");
      expect(ratio(over(rgb, a, glassOnStage), glassOnStage)).toBeGreaterThanOrEqual(3);
    });

    it("the slate's accent number reaches 3:1 as large text on the glass, over the stage and over a white picture", () => {
      const accent = hex("--st-accent");
      expect(ratio(accent, glassOnStage)).toBeGreaterThanOrEqual(3);
      expect(ratio(accent, glassOnWhite)).toBeGreaterThanOrEqual(3);
    });

    it("the accent's small words on their plate reach 4.5:1, even over a white picture", () => {
      const [plate, a] = tokenRgba("--st-accent-plate");
      for (const under of [glassOnStage, glassOnWhite]) expect(ratio(hex("--st-accent-light"), over(plate, a, under))).toBeGreaterThanOrEqual(4.5);
    });

    it("dimming a whole card to 0.6 would drop its words under AA over a white picture, so only the cover dims", () => {
      const card = glassOnWhite;
      const dimmedBg = over(card, 0.6, [255, 255, 255]);
      const dimmedWords = over([255, 246, 234], 0.6, [255, 255, 255]);
      expect(ratio(dimmedWords, dimmedBg)).toBeLessThan(4.5);
    });
  });
});

// The reel look's shared parts (components/reel/, CONTRACTS §100.2): their roles and labels, calm motion showing the
// end state at once, and BuildIn playing only when data arrives.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BeatBars, BuildIn, BUILD_CAP, CountStat, fillCells, FillGrid, IconTile, IsoSlab, PickOne, SlateHeader, Stamp, StepDots, stepPair, Tag } from "../src/components/reel/index.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A hand-run IntersectionObserver: `seeAll()` brings every observed element into view. */
const observers: { cb: IntersectionObserverCallback; els: Element[]; on: boolean }[] = [];
class FakeIO {
  private rec: { cb: IntersectionObserverCallback; els: Element[]; on: boolean };
  constructor(cb: IntersectionObserverCallback) {
    this.rec = { cb, els: [], on: true };
    observers.push(this.rec);
  }
  observe(el: Element) {
    this.rec.els.push(el);
  }
  disconnect() {
    this.rec.on = false;
  }
  unobserve() {}
  takeRecords() {
    return [];
  }
}
const seeAll = () =>
  act(() => {
    for (const o of observers.filter((x) => x.on)) o.cb(o.els.map((target) => ({ target, isIntersecting: true }) as IntersectionObserverEntry), o as unknown as IntersectionObserver);
  });

let host: HTMLDivElement;
let root: Root;
const render = (node: React.ReactNode) => act(() => root.render(node));
const $ = (sel: string) => host.querySelector(sel);
const $$ = (sel: string) => [...host.querySelectorAll(sel)];
const calm = () => document.documentElement.classList.add("reduce-motion");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  vi.stubGlobal("IntersectionObserver", FakeIO);
  observers.length = 0;
  sessionStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.documentElement.classList.remove("reduce-motion");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("StepDots", () => {
  it("is one image with the step in words; the dots are done, now and off", () => {
    render(<StepDots total={5} step={3} name="Cut" />);
    const img = $('[role="img"]')!;
    expect(img.getAttribute("aria-label")).toBe("Step 3 of 5: Cut");
    expect($$(".step-dots__dot").map((d) => d.className.replace("step-dots__dot is-", ""))).toEqual(["done", "done", "now", "off", "off"]);
  });
  it("says a failed step and a finished run", () => {
    render(<StepDots total={5} step={2} name="Find moments" failed />);
    expect($('[role="img"]')!.getAttribute("aria-label")).toBe("Step 2 of 5: Find moments, failed");
    expect($(".is-fail")).not.toBeNull();
    render(<StepDots total={5} step={6} />);
    expect($('[role="img"]')!.getAttribute("aria-label")).toBe("All 5 steps done");
    expect($$(".is-done")).toHaveLength(5);
  });
  it("keeps 3 to 11 dots", () => {
    render(<StepDots total={14} step={2} />);
    expect($$(".step-dots__dot")).toHaveLength(11);
    expect(stepPair(3, 5)).toBe("03/05");
    expect(stepPair(2, 11)).toBe("02/11");
  });
});

describe("SlateHeader", () => {
  it("full form: the dots' label, the number hidden from screen readers, a heading and a caption", () => {
    render(<SlateHeader step={3} total={5} stepName="YouTube" title="Set up YouTube" caption="2 done" icon={<svg />} />);
    expect($('[role="img"]')!.getAttribute("aria-label")).toBe("Step 3 of 5: YouTube");
    expect($(".slate__num")!.getAttribute("aria-hidden")).toBe("true");
    expect($(".slate__num")!.textContent).toBe("03/05");
    expect($("h3")!.textContent).toBe("Set up YouTube");
    expect($(".slate__caption")!.textContent).toBe("2 done");
    expect($(".icon-tile")).not.toBeNull();
  });
  it("the number is bone unless the slate is the screen's one accent thing (ADR-166)", () => {
    render(<SlateHeader step={3} total={5} title="Set up YouTube" />);
    expect($(".slate")!.classList.contains("slate--accent")).toBe(false);
    render(<SlateHeader accent step={3} total={5} title="Set up YouTube" />);
    expect($(".slate")!.classList.contains("slate--accent")).toBe(true);
  });
  it("compact row: dots and 03/05 on one line, then the title and one word", () => {
    render(<SlateHeader compact step={3} total={5} stepName="Cut" title="Stream, 2 h" status="Working" />);
    const lines = $$(".slate__line");
    expect(lines).toHaveLength(2);
    expect(lines[0]!.textContent).toBe("03/05");
    expect(lines[1]!.textContent).toBe("Stream, 2 hWorking");
  });
});

describe("CountStat", () => {
  const stat = (value: number, seenKey = "money-month") => (
    <CountStat label="This month" spoken="This month" value={value} format={(n) => `$${n.toFixed(2)}`} say={(n) => `${Math.floor(n)} dollars ${Math.round((n % 1) * 100)}`} seenKey={seenKey} change={{ text: "+$6.10 vs last month", good: true }} />
  );
  it("hides the moving figure and holds the final value in words", () => {
    render(stat(48.2));
    expect($(".count-stat__fig")!.getAttribute("aria-hidden")).toBe("true");
    expect($(".sr-only")!.textContent).toBe("This month: 48 dollars 20");
    expect($(".count-stat__change")!.textContent).toContain("▲");
  });
  it("waits at 0, counts up the first time it is seen, then rests", () => {
    render(stat(48.2));
    expect($(".count-stat")!.getAttribute("data-sight")).toBe("waiting");
    expect($(".count-stat__fig")!.textContent).toBe("$0.00");
    seeAll();
    act(() => vi.advanceTimersByTime(300));
    const mid = Number($(".count-stat__fig")!.textContent!.slice(1));
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(48.2);
    act(() => vi.advanceTimersByTime(600));
    expect($(".count-stat__fig")!.textContent).toBe("$48.20");
    expect($(".count-stat")!.getAttribute("data-sight")).toBe("rest");
  });
  it("counts up once a session: seen before, it shows its value at once", () => {
    render(stat(48.2));
    seeAll();
    act(() => vi.advanceTimersByTime(800));
    act(() => root.unmount());
    root = createRoot(host);
    render(stat(48.2));
    expect($(".count-stat")!.getAttribute("data-sight")).toBe("rest");
    expect($(".count-stat__fig")!.textContent).toBe("$48.20");
  });
  it("calm motion: the end state at once", () => {
    calm();
    render(stat(48.2, "calm-key"));
    expect($(".count-stat")!.getAttribute("data-sight")).toBe("rest");
    expect($(".count-stat__fig")!.textContent).toBe("$48.20");
  });
});

describe("IconTile, Tag and Stamp", () => {
  it("a tile with no label is hidden; with one it is an image", () => {
    render(<IconTile size={28}>{<svg />}</IconTile>);
    expect($(".icon-tile--28")!.getAttribute("aria-hidden")).toBe("true");
    render(<IconTile size={96} label="YouTube">{<svg />}</IconTile>);
    expect($(".icon-tile--96")!.getAttribute("aria-label")).toBe("YouTube");
  });
  it("a tag is plain text, never a button", () => {
    render(<Tag accent>9/10</Tag>);
    expect($(".tag-num--accent")!.tagName).toBe("SPAN");
    expect($("button")).toBeNull();
  });
  it("the stamp is aria-hidden, shows once per celebration and is gone when it ends", () => {
    render(<Stamp word="UPLOADED" play={1} />);
    expect($(".stamp-word")).toBeNull();
    act(() => vi.advanceTimersByTime(220));
    expect($(".stamp-word")!.getAttribute("aria-hidden")).toBe("true");
    expect($(".stamp-word")!.textContent).toBe("UPLOADED");
    expect($$(".stamp-word")).toHaveLength(1);
    act(() => vi.advanceTimersByTime(1400));
    expect($(".stamp-word")).toBeNull();
  });
  it("calm motion: no stamp at all", () => {
    calm();
    render(<Stamp word="SAVED" play={1} />);
    act(() => vi.advanceTimersByTime(600));
    expect($(".stamp-word")).toBeNull();
  });
});

describe("BuildIn", () => {
  const list = (keys: string[], initial = false) => (
    <BuildIn as="ul" initial={initial}>
      {keys.map((k) => (
        <span key={k}>{k}</span>
      ))}
    </BuildIn>
  );
  const arriving = () => $$(".build-in__item[data-arrive]").map((li) => li.textContent);
  it("a list already there when its page opens stays still", () => {
    render(list(["a", "b"]));
    expect(arriving()).toEqual([]);
  });
  it("plays when data arrives, capped at 8", () => {
    render(list([]));
    const keys = Array.from({ length: 12 }, (_, i) => `k${i}`);
    render(list(keys));
    expect(arriving()).toHaveLength(12);
    const at = $$(".build-in__item").map((li) => (li as HTMLElement).style.getPropertyValue("--i"));
    expect(at.slice(0, 3)).toEqual(["0", "1", "2"]);
    expect(Math.max(...at.map(Number))).toBe(BUILD_CAP - 1);
  });
  it("does nothing on a re-render with the same data, and a live item arrives alone", () => {
    render(list(["a", "b"], true));
    const first = $$(".build-in__item");
    render(list(["a", "b"], true));
    expect($$(".build-in__item")).toEqual(first);
    expect(first.map((li) => li.getAttribute("data-arrive"))).toEqual(["", ""]);
    render(list(["a", "b", "c"], true));
    expect(arriving()).toEqual(["c"]);
    // a filter that takes items away and puts them back never plays them again
    render(list(["c"], true));
    render(list(["a", "b", "c"], true));
    expect(arriving()).toEqual(["c"]);
  });
  it("calm motion: nothing arrives with motion", () => {
    calm();
    render(list([]));
    render(list(["a", "b"]));
    expect(arriving()).toEqual([]);
  });
});

describe("FillGrid", () => {
  it("is aria-hidden; one cell per unit up to 120, otherwise 1/120 each; the newest cell is marked", () => {
    expect(fillCells(48, 60, 1)).toEqual({ cells: 60, on: 48, newest: 47 });
    expect(fillCells(300, 600)).toEqual({ cells: 120, on: 60, newest: -1 });
    render(<FillGrid value={48} goal={60} added={1} />);
    expect($(".fill-grid")!.getAttribute("aria-hidden")).toBe("true");
    expect($$(".fill-grid__cell")).toHaveLength(60);
    expect($$(".fill-grid__cell.is-on")).toHaveLength(48);
    expect($$(".fill-grid__cell.is-new")).toHaveLength(1);
  });
  it("fills within 600 ms: never more than 10 ms a cell", () => {
    render(<FillGrid value={120} goal={120} />);
    const last = $$(".fill-grid__cell.is-on").at(-1) as HTMLElement;
    expect(parseInt(last.style.getPropertyValue("--d"))).toBeLessThanOrEqual(600);
  });
});

describe("PickOne", () => {
  const opts = [
    { value: "yt", body: "YouTube" },
    { value: "tt", body: "TikTok" },
    { value: "ig", body: "Instagram" },
  ];
  it("pick-one is a radiogroup: arrow keys move, Space picks, the others dim their cover only", () => {
    const picked: string[] = [];
    let value: string | null = "yt";
    const draw = () => render(<PickOne mode="one" label="Post to" options={opts.map((o) => ({ ...o, cover: <img alt="" /> }))} value={value} onChange={(v) => (picked.push(v), (value = v), draw())} />);
    draw();
    expect($('[role="radiogroup"]')!.getAttribute("aria-label")).toBe("Post to");
    const radios = $$('[role="radio"]') as HTMLButtonElement[];
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    radios[0]!.focus();
    act(() => void radios[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(document.activeElement).toBe(radios[1]);
    expect(picked).toEqual([]);
    act(() => void radios[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true })));
    expect(picked).toEqual(["tt"]);
    expect(($$('[role="radio"]') as HTMLElement[]).map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    expect($$(".pick-one__card.is-dim")).toHaveLength(2);
    expect($(".pick-one__card.is-flash")!.textContent).toBe("TikTok");
    act(() => vi.advanceTimersByTime(600));
    expect($(".pick-one__card.is-flash")).toBeNull();
    // the words are never dimmed: only the cover
    const css = readFileSync(join(import.meta.dirname, "..", "src", "styles", "reel.css"), "utf8");
    expect(css).toMatch(/\.pick-one__card\.is-dim \.pick-one__cover \{\s*opacity: 0\.6;/);
    expect(css).not.toMatch(/\.pick-one__card\.is-dim \{[^}]*opacity/);
  });
  it("pick-any is a group of checkboxes and nothing dims", () => {
    let value: string[] = ["yt"];
    const draw = () => render(<PickOne mode="any" label="Upload to" options={opts} value={value} onChange={(v) => ((value = v), draw())} />);
    draw();
    expect($('[role="group"]')).not.toBeNull();
    const boxes = $$('[role="checkbox"]') as HTMLButtonElement[];
    act(() => boxes[2]!.click());
    expect(value).toEqual(["yt", "ig"]);
    expect($$(".is-dim")).toHaveLength(0);
    act(() => ($$('[role="checkbox"]')[0] as HTMLButtonElement).click());
    expect(value).toEqual(["ig"]);
  });
  it("calm motion: no flash", () => {
    calm();
    let value: string | null = null;
    const draw = () => render(<PickOne mode="one" label="Pick" options={opts} value={value} onChange={(v) => ((value = v), draw())} />);
    draw();
    act(() => ($$('[role="radio"]')[1] as HTMLButtonElement).click());
    expect($(".is-flash")).toBeNull();
  });
});

describe("BeatBars", () => {
  const bars = [
    { value: 3, tip: "0:00:00 · score 3" },
    { value: 9, beat: true, tip: "0:00:30 · score 9" },
    { value: 5, tip: "0:01:00 · score 5" },
    { value: 8, beat: true, tip: "0:01:30 · score 8" },
  ];
  const chart = (onOpen?: (i: number) => void) => (
    <BeatBars
      bars={bars}
      summary="Moments along the video, 2 cut"
      ticks={["0:00", "1:00", "2:00", "3:00"]}
      caption="2 moments found"
      table={{ head: ["Time", "Score"], rows: [["0:00:30", "9"], ["0:01:30", "8"]] }}
      onOpen={onOpen}
      ringLabel={(i) => `Open the clip at ${bars[i]!.tip.split(" ")[0]}`}
      seenKey="beats"
    />
  );
  it("is one labelled image with a hidden table of the beats, one ring per cut, and at most 3 ticks", () => {
    const opened: number[] = [];
    render(chart((i) => opened.push(i)));
    expect($('[role="img"]')!.getAttribute("aria-label")).toBe("Moments along the video, 2 cut");
    expect($$(".beat-bars__bar")).toHaveLength(4);
    expect($$(".beat-bars__bar.is-beat")).toHaveLength(2);
    expect($$("table.sr-only tbody tr").map((r) => r.textContent)).toEqual(["0:00:309", "0:01:308"]);
    expect($$(".beat-bars__ticks span")).toHaveLength(3);
    const rings = $$(".beat-bars__ring") as HTMLButtonElement[];
    expect(rings.map((r) => r.getAttribute("aria-label"))).toEqual(["Open the clip at 0:00:30", "Open the clip at 0:01:30"]);
    act(() => rings[1]!.click());
    expect(opened).toEqual([3]);
    expect($(".beat-bars")!.getAttribute("data-edge-ok")).toBe("chart");
  });
  it("plays the first time it is seen; calm motion shows it at once", () => {
    render(chart());
    expect($(".beat-bars")!.getAttribute("data-sight")).toBe("waiting");
    seeAll();
    expect($(".beat-bars")!.getAttribute("data-sight")).toBe("play");
    act(() => root.unmount());
    root = createRoot(host);
    sessionStorage.clear();
    calm();
    render(chart());
    expect($(".beat-bars")!.getAttribute("data-sight")).toBe("rest");
  });
});

describe("IsoSlab", () => {
  it("is an image labelled for each state", () => {
    render(<IsoSlab />);
    expect($('[role="img"]')!.getAttribute("aria-label")).toBe("Video, moments, clips");
    render(<IsoSlab state="loading" />);
    expect($('[role="img"]')!.getAttribute("aria-label")).toBe("Getting your clips ready");
    expect($$(".iso-slab__layer")).toHaveLength(3);
  });
});

describe("reel.css keeps the house rules", () => {
  const css = readFileSync(join(import.meta.dirname, "..", "src", "styles", "reel.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  it("no cursor, no border or outline, and the stamp is a plate with no edge", () => {
    expect(css).not.toMatch(/cursor\s*:/);
    expect(css).not.toMatch(/(^|[\s;{])(border(?!-radius)|outline)(-[a-z]+)?\s*:(?!\s*(?:0|none)\s*;)/m);
    expect(/\.stamp-word \{([^}]*)\}/.exec(css)![1]).not.toMatch(/box-shadow|border:/);
  });
  it("animates only transform, opacity, colour and stroke-dashoffset", () => {
    for (const kf of css.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g))
      for (const prop of kf[1]!.matchAll(/([a-z-]+):/g)) expect(["opacity", "transform", "background-color", "stroke-dashoffset"]).toContain(prop[1]);
  });
  it("calm motion stops every animation, under both switches", () => {
    expect(css).toMatch(/html\.reduce-motion :is\([^)]*\.build-in__item[^)]*\) \{\s*animation: none !important;/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*:is\([^)]*\.beat-bars__bar[^)]*\) \{\s*animation: none !important;/);
  });
});

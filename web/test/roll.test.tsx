// Rolling numbers (components/Roll.tsx): the first number is only shown, a bigger one rolls up, a smaller one rolls
// down, reduced motion swaps with no roll, and screen readers get the final number alone.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let reduced = false;
vi.mock("../src/lib/prefs.ts", async (orig) => ({ ...(await orig<object>()), prefersReducedMotion: () => reduced }));

const { CountFixed, ghostsFor, Roll, rollCells, ROLL_MS, ROLL_POP_MS } = await import("../src/components/Roll.tsx");

let host: HTMLDivElement;
let root: Root;
const show = (n: number | null, text: string) => act(() => root.render(<Roll n={n} text={text} />));
const roll = () => host.querySelector(".roll")!;
/** What each rolling window holds, top to bottom. */
const strips = () => [...host.querySelectorAll(".roll__strip")].map((s) => s.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  reduced = false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("Roll", () => {
  it("shows the first number with no roll", () => {
    show(26_800, "26.8K");
    expect(roll().classList.contains("is-rolling")).toBe(false);
    expect(host.textContent).toBe("26.8K");
    expect(host.querySelector(".roll__strip")).toBeNull();
  });

  it("rolls up when the number grows, then rests on the plain text", () => {
    show(26_800, "26.8K");
    show(27_100, "27.1K");
    expect(roll().getAttribute("data-roll")).toBe("up");
    // 6 to 7 and 8 past 9 to 1; the old digit is on top and the strip ends on the new one.
    expect(strips()).toEqual(["67", "8901"]);
    act(() => vi.advanceTimersByTime(ROLL_MS + 100));
    expect(roll().classList.contains("is-rolling")).toBe(false);
    expect(host.textContent).toBe("27.1K");
  });

  it("rolls down when the number shrinks", () => {
    show(70, "70");
    show(68, "68");
    expect(roll().getAttribute("data-roll")).toBe("down");
    // The new digit is on top and the old one at the bottom: the strip slides down.
    expect(strips()).toEqual(["67", "890"]);
  });

  it("reads only the final number to screen readers while rolling", () => {
    show(6, "6");
    show(7, "7");
    expect(host.querySelector(".sr-only")!.textContent).toBe("7");
    expect(host.querySelector(".roll__row")!.getAttribute("aria-hidden")).toBe("true");
  });

  it("swaps with no roll under reduced motion", () => {
    reduced = true;
    show(70, "70");
    show(71, "71");
    expect(roll().classList.contains("is-rolling")).toBe(false);
    expect(host.textContent).toBe("71");
  });

  it("does not roll from or to no number", () => {
    show(null, "–");
    show(120, "120");
    expect(roll().classList.contains("is-rolling")).toBe(false);
    expect(host.textContent).toBe("120");
  });

  it("starts a fresh roll when the number changes again mid-roll", () => {
    show(1, "1");
    show(2, "2");
    act(() => vi.advanceTimersByTime(ROLL_MS / 2));
    show(1, "1");
    expect(roll().getAttribute("data-roll")).toBe("down");
    act(() => vi.advanceTimersByTime(ROLL_MS - 100));
    expect(roll().classList.contains("is-rolling")).toBe(true);
    act(() => vi.advanceTimersByTime(200));
    expect(host.textContent).toBe("1");
  });
});

describe("Roll pop (§79)", () => {
  const showPop = (n: number, text: string) => act(() => root.render(<Roll n={n} text={text} pop />));
  it("pops once when the number goes up, for ROLL_POP_MS", () => {
    showPop(812, "812");
    expect(roll().classList.contains("roll--pop")).toBe(false);
    showPop(849, "849");
    expect(roll().classList.contains("roll--pop")).toBe(true);
    act(() => vi.advanceTimersByTime(ROLL_POP_MS));
    expect(roll().classList.contains("roll--pop")).toBe(false);
  });
  it("never pops going down, without the prop, or under reduced motion", () => {
    showPop(812, "812");
    showPop(800, "800");
    expect(roll().classList.contains("roll--pop")).toBe(false);
    show(800, "800");
    show(900, "900");
    expect(roll().classList.contains("roll--pop")).toBe(false);
    reduced = true;
    showPop(900, "900");
    showPop(950, "950");
    expect(roll().classList.contains("roll--pop")).toBe(false);
  });
});

describe("rollCells", () => {
  it("lines the two numbers up from the right and keeps letters and dots still", () => {
    expect(rollCells("9.9K", "10K", "up")).toEqual([
      { kind: "still", char: "1" },
      { kind: "roll", digits: ["9", "0"] },
      { kind: "still", char: "K" },
    ]);
    expect(rollCells("$12.40", "$12.45", "up").filter((c) => c.kind === "roll")).toEqual([{ kind: "roll", digits: ["0", "1", "2", "3", "4", "5"] }]);
  });
});

describe("tabular digits by box", () => {
  it("boxes every digit at rest, and the text stays the number", () => {
    show(1_180, "1,180");
    expect(host.textContent).toBe("1,180");
    expect([...host.querySelectorAll(".dg")].map((d) => d.textContent)).toEqual(["1", "1", "8", "0"]);
  });

  it("never boxes a separator or a letter: they keep their own width (the owner: no gap in \"1.3K\")", () => {
    show(1_300, "1.3K");
    expect([...host.querySelectorAll(".dg")].map((d) => d.textContent)).toEqual(["1", "3"]);
    expect([...host.querySelectorAll(".ds")].map((d) => d.textContent)).toEqual(["."]);
    expect(host.querySelector(".roll")!.lastChild!.nodeType).toBe(Node.TEXT_NODE);
    show(1_400, "1.4K");
    expect([...host.querySelectorAll(".roll__row .ds")].map((d) => d.textContent)).toEqual(["."]);
    act(() => root.render(<CountFixed now="0:05" final="12:05" />));
    expect(host.querySelectorAll(".count-fixed > .ds")).toHaveLength(1);
  });

  it("boxes the still digits while rolling too, so the width never changes mid-roll", () => {
    show(26_800, "26.8K");
    show(27_100, "27.1K");
    expect(host.querySelectorAll(".roll__row .dg").length + host.querySelectorAll(".roll__col").length).toBe(3);
  });

  it("holds a count-up at its final width with empty ghosts", () => {
    expect(ghostsFor("$4.20", "$1,234.56")).toEqual({ digits: 3, chars: [","] });
    expect(ghostsFor("$1,234.56", "$1,234.56")).toEqual({ digits: 0, chars: [] });
    act(() => root.render(<CountFixed now="$4.20" final="$1,234.56" />));
    expect(host.textContent).toBe("$4.20");
    expect(host.querySelectorAll(".count-fixed__ghost .dg")).toHaveLength(3);
    expect(host.querySelector(".count-fixed__ghost")!.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("roll.css", () => {
  const css = readFileSync(join(__dirname, "../src/styles/roll.css"), "utf8");
  it("lasts as long as the component waits, eases slow in and slow out, and keeps digits one width", () => {
    expect(css).toContain(`--roll-dur: ${ROLL_MS}ms`);
    expect(css).toMatch(/animation:\s*var\(--roll-dur\)\s+var\(--ease-in-out\)/);
    expect(css).toContain("tabular-nums");
    expect(css).not.toMatch(/cursor\s*:/);
  });

  it("sizes each digit's box to the face's own digit (1ch), never a fixed em width wider than the digits", () => {
    // 1ch is the face's "0": every digit in a tabular face, the widest digit in Fugaz One and Fraunces. So a number
    // reads tight in every face and still never changes width when a digit changes.
    expect(css).toMatch(/\.dg,\s*\.roll__col \{[^}]*display: inline-block;[^}]*inline-size: 1ch;/);
    expect(css).not.toMatch(/--digit-w/);
    // Separators shrink only in the monospace face (its 1ch is exactly 0.6 em), never below their ink.
    expect(css).toMatch(/\.ds \{\s*margin-inline: clamp\(-0\.17em, calc\(-0\.17em \+ max\(1ch - 0\.6em, 0\.6em - 1ch\) \* 60\), 0em\);/);
  });

  it("every rolling number is drawn in the mono face (never Fraunces or Fugaz One), chips keep Inter", () => {
    expect(css).toMatch(/\.roll \{[^}]*font-family: var\(--font-num\);[^}]*letter-spacing: var\(--num-track\);/);
    expect(css).toMatch(/\.help-panel__count\) \.roll \{\s*font-family: inherit;/);
  });

  it("no style anywhere gives a number's inner spans a width, a gap or flex of their own", () => {
    const dir = join(__dirname, "../src/styles");
    const all = readdirSync(dir).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
    expect(all).not.toMatch(/--digit-w/);
    // A descendant "span" rule around a number reaches its digit boxes (the old ".post__metrics span" put a flex gap
    // between every character); the metric's own span is its direct child.
    expect(all).not.toMatch(/\.post__metrics span\b/);
    expect(all).toMatch(/\.post__metrics > span \{/);
  });
});

// Clips Funded's navigation per device (docs/CONTRACTS.md §101 S13, ADR-169): the shell's one nav choice read from
// <html data-nav> (Clip Factory's shell writes it, §98), the phone's tabs with a word each and Chat beside them, every
// page reachable in every nav, the short rail words read with their full names, and the bar's boxes in the CSS.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stNav } from "../src/stories/nav.ts";

vi.mock("../src/stories/screens/Dashboard.tsx", () => ({ DashboardScreen: () => null }));
const { NAV_PLAN, shortName, tabName } = await import("../src/stories/StoriesApp.tsx");

const FRAME = readFileSync(join(import.meta.dirname, "..", "src", "stories", "styles", "st-frame.css"), "utf8");
const TOKENS = readFileSync(join(import.meta.dirname, "..", "src", "stories", "styles", "glass-tokens.css"), "utf8");
const rule = (css: string, sel: string) => {
  const at = css.indexOf(`${sel} {`);
  expect(at, sel).toBeGreaterThanOrEqual(0);
  return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
};

describe("which nav (stories/nav.ts)", () => {
  afterEach(() => {
    delete document.documentElement.dataset.nav;
    vi.unstubAllGlobals();
  });
  const wide = (on: boolean) => vi.stubGlobal("matchMedia", (q: string) => ({ matches: on && q.includes("768"), media: q, addEventListener() {}, removeEventListener() {} }));

  it("takes the shell's own choice, whatever the width", () => {
    wide(true);
    for (const nav of ["tabbar", "rail", "sidebar"] as const) {
      document.documentElement.dataset.nav = nav;
      expect(stNav()).toBe(nav);
    }
  });

  // Changed on purpose (§101 S13 N-fallback): without the shell's choice it follows the shell's own rule (lib/navClass.ts,
  // size and pointer), so a phone on its side keeps the phone's bars instead of the 768 px column.
  const size = (width: number, height: number, coarse: boolean) => {
    vi.stubGlobal("innerWidth", width);
    vi.stubGlobal("innerHeight", height);
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: coarse && q.includes("coarse"), media: q, addEventListener() {}, removeEventListener() {} }));
  };
  it("without one, follows the shell's rule: size and pointer", () => {
    size(1440, 900, false);
    expect(stNav()).toBe("sidebar");
    size(820, 1180, true);
    expect(stNav()).toBe("rail");
    size(402, 874, true);
    expect(stNav()).toBe("tabbar");
    size(874, 402, true);
    expect(stNav()).toBe("tabbar");
    document.documentElement.dataset.nav = "something-else";
    size(402, 874, true);
    expect(stNav()).toBe("tabbar");
  });
});

describe("every page, in every nav", () => {
  const all = NAV_PLAN.sidebar.map((p) => p.label);

  it("the sidebar keeps all twelve, Dashboard on top, then Make, Check, Talk and the studio's own", () => {
    expect(all).toEqual(["Dashboard", "Ideas", "Characters", "Vehicles", "Production", "Series", "Review", "Library", "Chat", "References", "Social accounts", "Settings"]);
    expect(NAV_PLAN.sidebar.map((p) => p.group)).toEqual(["top", "make", "make", "make", "make", "make", "check", "check", "talk", "talk", "own", "own"]);
  });

  // Changed on purpose (§106): the words are the tabs' names for screen readers now, none is drawn on the bar.
  it("the phone: Home, Ideas, Make, Review and More by name, Chat in the round button, the rest in More", () => {
    expect(NAV_PLAN.tabs).toEqual(["Home", "Ideas", "Make", "Review", "More"]);
    expect(tabName("Home", "Dashboard")).toBe("Home, Dashboard");
    expect(tabName("Ideas", "Ideas")).toBe("Ideas");
    expect(tabName("Make", "Production")).toBe("Make, Production");
    // More's tiles: one line each, the rail's short word only where the whole name would need two.
    expect(NAV_PLAN.tiles).toEqual(["Characters", "Vehicles", "Series", "Library", "References", "Social", "Settings"]);
    expect(NAV_PLAN.circle).toBe("Chat");
    expect(NAV_PLAN.more).toEqual(["Characters", "Vehicles", "Series", "Library", "References", "Social accounts", "Settings"]);
    // Dashboard, Ideas, Production and Review are tabs: with Chat and More's seven, nothing is left out.
    expect(new Set([...NAV_PLAN.more, "Dashboard", "Ideas", "Production", "Review", "Chat"])).toEqual(new Set(all));
  });

  it("the rail's short words fit its 68 px (13 px mono, 7.8 px a letter) and are read with the full name", () => {
    for (const p of NAV_PLAN.sidebar) expect(p.rail.length * 7.8, p.rail).toBeLessThanOrEqual(68);
    expect(NAV_PLAN.sidebar.find((p) => p.label === "Social accounts")!.rail).toBe("Social");
    expect(shortName("Social", "Social accounts")).toBe("Social accounts");
    expect(shortName("Home", "Dashboard")).toBe("Home, Dashboard");
    expect(shortName("Ideas", "Ideas")).toBeUndefined();
  });
});

describe("the boxes (st-frame.css, glass-tokens.css)", () => {
  // Changed on purpose (§106, redrawn 2026-12-18): one flat bar flush with the bottom, six equal cells (Chat the sixth),
  // 52 tall above the home indicator's room, no circles.
  it("the phone bar is 52 tall above the home indicator, edge to edge, Chat its sixth equal cell", () => {
    expect(TOKENS).toContain("--st-nav-bar-h: 52px;");
    expect(TOKENS).toContain("--st-nav-lens-w: 100%;");
    expect(TOKENS).toContain("--st-bar-room: calc(var(--st-nav-bar-h) + var(--st-nav-bar-bottom) + 32px);");
    expect(TOKENS).toContain("--st-nav-bar-bottom: env(safe-area-inset-bottom, 0px);");
    expect(TOKENS).toContain("--st-nav-cell: calc((100vw - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)) / 6);");
    const bar = rule(FRAME, '.stories-app[data-st-nav="tabbar"] .st-tabbar');
    expect(bar).toContain("bottom: 0;");
    expect(bar).toContain("left: 0;");
    expect(bar).toContain("right: 0;");
    expect(bar).toContain("border-radius: 0;");
    expect(bar).toContain("height: calc(var(--st-nav-bar-h) + var(--st-nav-bar-bottom));");
    expect(bar).toContain("var(--st-nav-cell)");
    const circle = rule(FRAME, '.stories-app[data-st-nav="tabbar"] .st-circle');
    expect(circle).toContain("bottom: var(--st-nav-bar-bottom);");
    expect(circle).toContain("width: var(--st-nav-cell);");
    expect(circle).toContain("border-radius: 0;");
  });

  it("the nav is the shell's choice, never a width of its own", () => {
    expect(FRAME).not.toMatch(/@media \(min-width: 768px\)/);
    expect(FRAME).toMatch(/\.stories-app:where\(:not\(\[data-st-nav="tabbar"\]\)\) :is\(\.st-top, \.st-more\) \{\s*display: none;/);
  });

  // Changed on purpose (§106, the owner, 2026-12-16: "remove the text on the navigation bar completely"): the tab bar
  // draws no words at all; each tab is read by its aria-label. The dots stay the accent.
  it("the tab bar draws no words and no dot or circle (a thin indicator slides instead); the count is tight figures", () => {
    expect(FRAME).not.toContain(".st-tabbar__label");
    expect(readFileSync(join(import.meta.dirname, "..", "src", "stories", "StoriesApp.tsx"), "utf8")).not.toContain("st-tabbar__label");
    expect(rule(FRAME, ".st-tabbar__dot")).toContain("display: none;");
    expect(rule(FRAME, ".stories-app .glide--st-tab")).toContain("border-radius: 0;");
    expect(rule(FRAME, ".st-count")).toContain("letter-spacing: var(--st-num-track);");
    expect(rule(FRAME, ".st-rail__dot")).toContain("background: var(--st-accent);");
  });
});

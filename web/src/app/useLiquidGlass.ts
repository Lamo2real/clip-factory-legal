import { useEffect } from "react";
import { watchLiquidGlass } from "../lib/liquidGlass.ts";
import { readPageBackdrop } from "../lib/glassMirror.ts";
import { CLIP_INK_L, gpuGlass, inkPairs, knownGpu, sharedOverlayInk, watchMirrorGlass, whenGpuKnown, type InkPalette } from "../lib/mirrorGlass.ts";
import { DARK_TEXT_TOKENS, TEXT_TOKENS, WARN_INK } from "../lib/background.ts";
import { decideLens, lensPart } from "../lib/lensReady.ts";

/**
 * Every Clip Factory surface that draws its own backdrop-filter (the panes, the bars, the sheets and toasts, the Ask
 * launcher and panel, the glass buttons and chips, the workspace switch and its list, the drop layer): CONTRACTS §60.
 * The shell's switch is here too, in both apps, so it is the same glass in both (§45.38). Clips Funded's own glass
 * (.st-glass) has its own watcher (stories/glass/lens.ts).
 */
export const LIQUID_SURFACES = [
  ".glass",
  ".btn--glass",
  ".chip",
  ".ws-switch",
  ".ws-round",
  ".ws-switch-host--topbar > .live-dot",
  ".ws-menu",
  ".drop-layer--clips",
].join(", ");

/** The layers that are always on screen (the bars, the floating layers, the switch) bend first, then the page's. */
export const LIQUID_FIRST = [
  ".sidebar",
  ".tabbar",
  ".topbar",
  ".update-bar",
  ".setup-todo",
  ".setup-todo-bar__glass",
  ".help-launcher",
  ".help-panel",
  ".tt-sheet",
  ".sheet",
  ".toast",
  ".money-dock",
  ".ws-switch",
  ".ws-round",
  ".ws-menu",
  ".live-dot",
].join(", ");

/**
 * Bends only what bends today: a surface whose own backdrop-filter is on (glass inside glass, the title plates, the
 * desktop window's sidebar and anything the reduced-transparency rules switched off draw none, and stay so).
 * Clips Funded's page ([data-own-glass]) is its own (its own watcher), except the shell's switch over it.
 */
export function liquidSkip(el: HTMLElement): boolean {
  // (marked by a neutral attribute, never its class: Clip Factory's bundle carries no Clips Funded name, ci.yml)
  if (el.closest("[data-own-glass]") && !el.closest(".ws-switch-host, .ws-switch, .ws-menu")) return true;
  // (bending already: by its own lens, or by the copy of the backdrop, whose class turns its backdrop-filter off)
  if (el.classList.contains("lg-on") || el.classList.contains("lg-mirrored")) return false;
  const cs = getComputedStyle(el);
  const f = cs.backdropFilter || cs.getPropertyValue("-webkit-backdrop-filter");
  // (glass draws a backdrop-filter of its own, never a blur any more, §63: its saturation and dimming)
  return !f || f === "none";
}

/**
 * What keeps its glass without a canvas in WebKit (§63 G5): small controls (React writes their words in place, and a
 * lens that small shows nothing), and glass that lies over the page rather than straight on the backdrop: the bars the
 * page scrolls under, the floating layers and dialogs, the setup list as a pill and its panel (pages scroll under
 * them), the switch on the sidebar and its list. The setup list as a column (.setup-todo--rail, a wide screen) is a pane
 * on the backdrop: the page is padded clear of it, never under it, so it is clear glass like every pane (owner,
 * 2026-11-30). The canvas holds the backdrop only,
 * so over the page it would hide what lies under it; these keep their tint, through which the page shows (no blur).
 */
export const MIRROR_SKIP = [
  ".btn--glass",
  ".chip",
  ".ws-round",
  ".live-dot",
  ".ws-switch",
  ".ws-menu",
  ".tabbar",
  ".update-bar",
  ".setup-todo:not(.setup-todo--rail)",
  ".setup-todo__pill",
  ".setup-todo-panel",
  ".select-bar",
  ".mk__dialog",
  ".help-viewer",
  ".setup-todo-bar__glass",
  ".help-launcher",
  ".help-panel",
  ".tt-sheet",
  ".sheet",
  ".toast",
  ".money-dock",
  ".drop-layer--clips",
].join(", ");

/** The page's title panes and the panes of words between panels (glass.css: one per group of words, column wide, no
 * filter of their own, out of the bending budget over the page) are clear magnifying glass too where the copy runs:
 * one even neutral smoke set for their words, no colour, never a box per line (owner, 2026-11-30, §63 G10). */
export const MIRROR_PLATES = ".page-head__text, .dash-head__text, .home-row__intro, .week__head, .week__learn, .week__money, .review-count, .setup-part__title, .earn__title, .perf__head, .skill-meta";

/**
 * Adaptive ink (§63 G13): where the lens bends a copy of the backdrop, each block of words takes bone or its dark twin
 * (glass.css [data-ink]) by what lies under it. Words with a fill of their own keep their colour: the CTA and action
 * buttons, bone buttons, the selected pill and sliding highlight, anything on or pressed, the badges and counts.
 */
export const CLIP_INK: InkPalette = {
  pairs: inkPairs({ ...TEXT_TOKENS, "--warn-ink": WARN_INK.light }, { ...DARK_TEXT_TOKENS, "--warn-ink": WARN_INK.dark }),
  solid: '.btn--primary, .btn--action, .btn--bone, .hold-btn, .is-selected, .is-on, .is-active, [aria-pressed="true"], [aria-checked="true"], [aria-selected="true"], [aria-current="page"], .badge, .glide, .sidebar__count',
};

/**
 * The shell's switch and Live chip lie over the sidebar with white words and no colour of their own (§45.38): they
 * take adaptive ink as one more block of the sidebar, dark over a bright sky (html[data-ws-ink="dark"], glide.css),
 * so they never need a plate of their own.
 */
export const SWITCH_WORDS = ".ws-dock .ws-switch__opt, .ws-dock > .ws-dock__live > .live-dot";
export const SWITCH_OVER_SIDEBAR = {
  pane: ".sidebar",
  words: SWITCH_WORDS,
  ink: sharedOverlayInk("clip"),
};

/** WebKit's lens draws each surface on the GPU when it moves: a phone keeps a few fewer surfaces bending (ADR-122). */
export function mirrorBudget(): { budget: number; maxArea: number } {
  const coarse = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  return coarse ? { budget: 16, maxArea: 4 } : { budget: 24, maxArea: 8 };
}

/** Where WebGL runs, every pane on the backdrop bends a copy of it on the GPU, in every browser (lib/mirrorGlass.ts):
 * clear glass under one even neutral smoke per pane, just strong enough for its words (lib/glassSmoke.ts, §63 G4). */
export const canMirror = gpuGlass;

const LESS_SEE_THROUGH = "(prefers-reduced-transparency: reduce), (prefers-contrast: more)";

/**
 * Real liquid glass where the browser can draw it: Chromium (html.refract), outside the desktop window's see-through
 * look (there the desktop is behind the page, where no web filter can see it, and the Mac's own glass is drawn by the
 * system) and not when the device asks for less transparency (solid glass, nothing to bend).
 */
export function useLiquidGlass(): void {
  useEffect(() => {
    const html = document.documentElement;
    const media = typeof matchMedia === "function" ? matchMedia(LESS_SEE_THROUGH) : null;
    let stop: (() => void) | null = null;
    // Whether the lens can run here: known at once on a later visit, else once the page is first idle (until then
    // Chromium bends with its own lens, and WebKit keeps the tint).
    let hasGpu = knownGpu() ?? false;
    // (the page is never marked lens-ready before this is known: the answer can switch the watchers over, lib/lensReady.ts)
    let decided = knownGpu() !== null;
    const update = () => {
      const refract = html.classList.contains("refract");
      const gpu = !html.classList.contains("see-through") && !media?.matches && hasGpu;
      const want = (refract || gpu) && !html.classList.contains("see-through") && !media?.matches;
      decideLens(decided ? want : null);
      if (want && !stop) {
        const stops: (() => void)[] = [];
        // (each watcher says when its lenses are all drawn; both are counted from the start)
        const mirrorPart = gpu ? lensPart() : null;
        const bendPart = refract ? lensPart() : null;
        stops.push(() => (mirrorPart?.dispose(), bendPart?.dispose()));
        // The panes on the backdrop: clear glass, the backdrop bent on the GPU, one even neutral smoke over each, just
        // enough for each block's ink (bone, or its dark twin over a bright part: CLIP_INK) to keep AA (every browser).
        if (gpu) stops.push(watchMirrorGlass(document.body, { selector: `${LIQUID_SURFACES}, ${MIRROR_PLATES}`, first: LIQUID_FIRST, skip: (el) => !el.matches(MIRROR_PLATES) && liquidSkip(el), mirrorSkip: (el) => el.matches(MIRROR_SKIP), layers: () => readPageBackdrop(document, "clip"), inkL: CLIP_INK_L, ink: CLIP_INK, overlay: SWITCH_OVER_SIDEBAR, ...mirrorBudget(), onSettled: (s) => mirrorPart?.set(s) }));
        // Chromium: the glass over the page (bars, floating layers, the switch, small controls) bends the page itself.
        // (without a GPU, one pass and no fringe: each pass is drawn on the CPU there)
        if (refract) stops.push(watchLiquidGlass(document.body, { selector: LIQUID_SURFACES, first: LIQUID_FIRST, skip: gpu ? (el) => liquidSkip(el) || el.classList.contains("lg-mirrored") : liquidSkip, passes: gpu ? 3 : 1, zoom: gpu, onSettled: (s) => bendPart?.set(s) }));
        stop = () => stops.forEach((s) => s());
      }
      else if (!want && stop) {
        stop();
        stop = null;
      }
    };
    update();
    const unwait = whenGpuKnown((g) => {
      if (!decided) {
        decided = true;
        if (g === hasGpu) return update();
      }
      if (g === hasGpu) return;
      hasGpu = g;
      stop?.();
      stop = null;
      update();
    });
    media?.addEventListener("change", update);
    // The look (see-through or not) is a class on <html>.
    const looks = new MutationObserver(update);
    looks.observe(html, { attributes: true, attributeFilter: ["class"] });
    return () => {
      media?.removeEventListener("change", update);
      looks.disconnect();
      unwait();
      stop?.();
      decideLens(null);
    };
  }, []);
}

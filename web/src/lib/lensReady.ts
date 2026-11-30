// When every lens on the page is drawn (html[data-lens-ready="1"], and a "lens-ready" event on window): for the page's
// own tests, which wait for this instead of a timer (a lens is drawn a few frames after its surface appears, two new
// maps a frame, each decoded first; a busy machine stretches that). Each lens watcher is one part and says, at the end of
// each of its passes, whether it is settled; the page is ready once it is known whether the lens runs at all and, if it
// does, every part is settled and still so one frame later. Anything that changes the page (a new screen, a resize, a
// surface that changes size) takes the mark off at once, before any frame, so a check never reads the last page's mark.

export const LENS_READY_EVENT = "lens-ready";

export interface LensPart {
  /** this watcher's state at the end of a pass: every lens it wants is drawn at its size (true), or not yet (false) */
  set(settled: boolean): void;
  /** the watcher stopped: it no longer counts */
  dispose(): void;
}

interface State {
  settled: boolean;
}

const parts = new Set<State>();
/** whether lenses run on this page: null until known (the GPU's answer can switch the watchers over) */
let want: boolean | null = null;
let confirm = 0;

const html = () => (typeof document === "undefined" ? null : document.documentElement);

function settledNow(): boolean {
  if (want === null) return false;
  if (!want) return true;
  if (!parts.size) return false;
  for (const p of parts) if (!p.settled) return false;
  return true;
}

function unready(): void {
  if (confirm) {
    cancelAnimationFrame(confirm);
    confirm = 0;
  }
  const el = html();
  if (el && el.dataset.lensReady !== undefined) delete el.dataset.lensReady;
}

function check(): void {
  if (!settledNow() || confirm || html()?.dataset.lensReady === "1" || typeof requestAnimationFrame !== "function") return;
  // (one frame later, still settled: a pass of one watcher never makes the page ready while the other is mid-change)
  confirm = requestAnimationFrame(() => {
    confirm = 0;
    const el = html();
    if (!el || !settledNow() || el.dataset.lensReady === "1") return;
    el.dataset.lensReady = "1";
    dispatchEvent(new Event(LENS_READY_EVENT));
  });
}

/** One lens watcher's say in the page's readiness (not settled until it says so). */
export function lensPart(): LensPart {
  const p: State = { settled: false };
  parts.add(p);
  unready();
  return {
    set(settled: boolean) {
      if (!parts.has(p)) return;
      if (!settled) {
        p.settled = false;
        return unready();
      }
      if (p.settled) return;
      p.settled = true;
      check();
    },
    dispose() {
      if (!parts.delete(p)) return;
      unready();
      check();
    },
  };
}

/** Whether lenses run on this page (false: nothing bends, ready at once); null: not known yet (never ready). */
export function decideLens(w: boolean | null): void {
  if (w === want) return;
  want = w;
  unready();
  check();
}

/** The page is ready now (the mark is on). */
export function lensIsReady(): boolean {
  return html()?.dataset.lensReady === "1";
}

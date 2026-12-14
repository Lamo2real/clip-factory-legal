// Jobs and the Library's motion (docs/CONTRACTS.md §79, L1 to L5): the small glue between the shared primitives
// (lib/pixel.ts, lib/listRise.ts) and these screens. Nothing here draws by itself; every effect it starts checks calm
// motion and Clips Funded itself.
import { useEffect, useRef, useState, type RefObject } from "react";
import { burst } from "../../lib/confetti.ts";
import { clipsHidden } from "../../app/shell.ts";
import { pixelCalm, pixelDissolve, pixelReturn } from "../../lib/pixel.ts";

/** How long a job that just turned Ready shows its full, done bar before the row settles (the done sheen is 900 ms). */
export const JUST_READY_MS = 1400;
/** The tail of that: the bar fades out over --t-quick before it goes. */
export const DONE_FADE_MS = 200;

/** The element that carries `data-rise="<id>"` inside `root` (a list row), or null. */
export function riseOf(root: ParentNode | null | undefined, id: string): HTMLElement | null {
  if (!root) return null;
  return root.querySelector<HTMLElement>(`[data-rise="${CSS.escape(id)}"]`);
}

/** The middle of an element on screen, or undefined (burst then goes off from its own default place). */
export function middleOf(el: Element | null): { x: number; y: number } | undefined {
  if (!el) return undefined;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return undefined;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** A job finished while the owner watched: the pixel win from where it shows (lib/confetti.ts's pixel look). */
export function readyBurst(el: Element | null): void {
  burst(middleOf(el), 90, { look: "pixel" });
}

/**
 * The ids that just turned Ready, each kept for JUST_READY_MS: the row (or the page) shows its full bar as done, the
 * tick draws and the sheen crosses once. `mark(id)` starts one; the same id again restarts its time.
 */
export function useJustReady(): { just: ReadonlySet<string>; fading: ReadonlySet<string>; mark: (id: string) => void } {
  const [just, setJust] = useState<ReadonlySet<string>>(() => new Set());
  const [fading, setFading] = useState<ReadonlySet<string>>(() => new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>[]>());
  useEffect(() => {
    const all = timers.current;
    return () => {
      for (const list of all.values()) list.forEach(clearTimeout);
      all.clear();
    };
  }, []);
  const drop = (set: ReadonlySet<string>, id: string) => {
    if (!set.has(id)) return set;
    const next = new Set(set);
    next.delete(id);
    return next;
  };
  const mark = (id: string) => {
    timers.current.get(id)?.forEach(clearTimeout);
    setJust((s) => new Set(s).add(id));
    setFading((s) => drop(s, id));
    timers.current.set(id, [
      setTimeout(() => setFading((s) => new Set(s).add(id)), JUST_READY_MS - DONE_FADE_MS),
      setTimeout(() => {
        timers.current.delete(id);
        setJust((s) => drop(s, id));
        setFading((s) => drop(s, id));
      }, JUST_READY_MS),
    ]);
  };
  return { just, fading, mark };
}

/**
 * The Progress bar inside `wrap` shows its done state (components.css .progress.is-done) while `on`. ui.tsx's
 * Progress takes no class of its own yet, so the class goes on its element here; React never rewrites it (the
 * className it renders does not change).
 */
export function useDoneBar(wrap: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    const bar = wrap.current?.querySelector(".progress");
    if (!bar) return;
    bar.classList.toggle("is-done", on);
  });
}

/** Above toasts and tooltips, just under the pixel layer (75) and the sheet scrims (80). */
const GHOST_Z = 74;
/** A ghost is always gone by then, whatever happens to the frames. */
const GHOST_MAX_MS = 2000;

/**
 * Deletes (§79 L2): each row crumbles where it was (pixelDissolve), while the delete itself happens at the tap. The row
 * leaves the list at once (so Undo, the toast and the server never wait on a motion) and a stand-in copy of it, a fixed
 * overlay on document.body that takes no pointer and is hidden from screen readers, plays the crumble over the gap
 * the neighbours close. The copy drops the glass's own mirror canvas (an empty copy) and every id. Calm motion, Clips
 * Funded on screen, or a row off screen: nothing.
 */
export function crumble(els: (HTMLElement | null)[], dir: "left" | "right" | "down" = "left"): void {
  if (typeof document === "undefined" || pixelCalm() || clipsHidden()) return;
  for (const el of els) {
    if (!el?.isConnected) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < 0 || r.top > window.innerHeight) continue;
    const ghost = el.cloneNode(true) as HTMLElement;
    for (const n of Array.from(ghost.querySelectorAll(".lg-mirror"))) n.remove();
    for (const n of [ghost, ...Array.from(ghost.querySelectorAll("[id]"))]) n.removeAttribute("id");
    ghost.removeAttribute("data-rise");
    ghost.classList.add("pixel-ghost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.inert = true;
    Object.assign(ghost.style, {
      position: "fixed",
      left: `${r.left}px`,
      top: `${r.top}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
      margin: "0",
      zIndex: String(GHOST_Z),
      pointerEvents: "none",
      listStyle: "none",
    });
    document.body.appendChild(ghost);
    const gone = () => ghost.remove();
    void pixelDissolve(ghost, { dir }).then(gone, gone);
    window.setTimeout(gone, GHOST_MAX_MS);
  }
}

/**
 * Undo after a delete: the ids that came back step back in (pixelReturn) as soon as their rows are on the page again.
 * Call `back(ids)` from the store's "back" news; the rows are found under `root` by data-rise.
 */
export function useReturning(root: RefObject<HTMLElement | null>): (ids: readonly string[]) => void {
  const pending = useRef<string[]>([]);
  const tries = useRef(0);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!pending.current.length) return;
    const left: string[] = [];
    for (const id of pending.current) {
      const el = riseOf(root.current, id);
      if (el) pixelReturn(el);
      else left.push(id);
    }
    // A row that is not drawn yet (the list re-renders after the store) gets one more look; then it is let go.
    pending.current = ++tries.current < 4 ? left : [];
    if (pending.current.length) {
      const t = setTimeout(() => setTick((n) => n + 1), 50);
      return () => clearTimeout(t);
    }
  }, [tick, root]);
  return (ids) => {
    pending.current = [...pending.current, ...ids];
    tries.current = 0;
    setTick((n) => n + 1);
  };
}

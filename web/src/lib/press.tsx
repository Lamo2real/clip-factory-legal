// The motion kit both apps share (calm UI, styles/press.css). Decoration only: it never delays a handler, never
// blocks a second tap and moves transform / translate / scale / opacity alone. Calm motion (the system's setting or
// html.reduce-motion, which follows the app on screen) stills all of it.
//
//  - `data-press` on any button or link: it dips on pointer down, springs back on release, and a soft light spreads
//    from the exact tap point inside its shape. "strong" for main buttons. One listener on document (installPress).
//  - usePressState + PressLabel: idle -> busy (a thin ring) -> done (a tick draws itself) or error (a short nudge).
//  - sendOff(from, to): small cards lift out of a button and glide to where the work went; the target pulses once.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { calmNow } from "./drawIn.tsx";

export const PRESS_IN_MS = 90;
export const PRESS_OUT_MS = 240;
export const PRESS_LIGHT_MS = 420;
export const SEND_OFF_MS = 620;
export const PRESS_SCALE = 0.97;
/** How long "done" and "error" stay before the button reads as itself again. */
export const PRESS_DONE_MS = 1600;
export const PRESS_ERROR_MS = 900;
/** The same curves as --press-ease-out and --press-ease-spring (styles/press.css). */
const EASE_OUT = "cubic-bezier(.2,.7,.2,1)";
const EASE_SPRING = "cubic-bezier(.3,1.4,.5,1)";

/** element.animate where there is one; motion is never worth an error. */
function play(el: Element, frames: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  if (typeof el.animate !== "function") return null;
  try {
    return el.animate(frames, options);
  } catch {
    return null;
  }
}

/* ---------- The press ---------- */

interface Held {
  el: HTMLElement;
  down: Animation | null;
  at: number;
  light: HTMLElement | null;
}

/** One soft light from (x, y) in the viewport, or from the centre, clipped to the element's own shape. */
function light(el: HTMLElement, x?: number, y?: number): HTMLElement | null {
  // A static element cannot hold the light inside itself.
  if (getComputedStyle(el).position === "static") return null;
  el.querySelector(":scope > .press-light")?.remove();
  const r = el.getBoundingClientRect();
  const px = x === undefined ? r.width / 2 : x - r.left;
  const py = y === undefined ? r.height / 2 : y - r.top;
  const reach = Math.hypot(Math.max(px, r.width - px), Math.max(py, r.height - py));
  const box = document.createElement("span");
  box.className = "press-light";
  box.setAttribute("aria-hidden", "true");
  const spot = document.createElement("span");
  spot.className = "press-light__spot";
  spot.style.left = `${px - reach}px`;
  spot.style.top = `${py - reach}px`;
  spot.style.width = spot.style.height = `${reach * 2}px`;
  box.appendChild(spot);
  el.appendChild(box);
  const strength = el.dataset.press === "strong" ? 0.24 : 0.12;
  const spread = play(
    spot,
    [
      { transform: "scale(0.12)", opacity: strength },
      { opacity: strength * 0.8, offset: 0.45 },
      { transform: "scale(1)", opacity: 0 },
    ],
    { duration: PRESS_LIGHT_MS, easing: EASE_OUT, fill: "forwards" },
  );
  const gone = () => box.remove();
  if (spread) spread.onfinish = gone;
  else setTimeout(gone, PRESS_LIGHT_MS);
  return box;
}

function pressable(target: EventTarget | null): HTMLElement | null {
  const el = target instanceof Element ? target.closest<HTMLElement>("[data-press]") : null;
  return el && !el.matches(':disabled, [aria-disabled="true"]') ? el : null;
}

const installed = new WeakMap<Document, () => void>();

/** One delegated listener for every `data-press` in both apps (main.tsx). Returns the way to take it off. */
export function installPress(root: Document = document): () => void {
  const already = installed.get(root);
  if (already) return already;
  const held = new Map<number | "key", Held>();

  const release = (key: number | "key", cancelled: boolean) => {
    const h = held.get(key);
    if (!h) return;
    held.delete(key);
    delete h.el.dataset.pressed;
    // A press that became a scroll or a drag was no tap: its light goes at once.
    if (cancelled) h.light?.remove();
    // A tap quicker than the press still shows the whole press first.
    const wait = cancelled ? 0 : Math.max(0, PRESS_IN_MS - (Date.now() - h.at));
    const up = play(h.el, [{ scale: String(PRESS_SCALE) }, { scale: "1" }], { duration: PRESS_OUT_MS, delay: wait, easing: EASE_SPRING, fill: "forwards" });
    if (!up) {
      h.down?.cancel();
      return;
    }
    up.onfinish = () => {
      h.down?.cancel();
      up.cancel();
    };
  };

  const press = (key: number | "key", el: HTMLElement, x?: number, y?: number) => {
    release(key, true);
    if (calmNow()) return;
    const box = light(el, x, y);
    const down = play(el, [{ scale: "1" }, { scale: String(PRESS_SCALE) }], { duration: PRESS_IN_MS, easing: EASE_OUT, fill: "forwards" });
    el.dataset.pressed = "";
    held.set(key, { el, down, at: Date.now(), light: box });
  };

  const onDown = (e: Event) => {
    const p = e as PointerEvent;
    if (p.button) return;
    const el = pressable(p.target);
    if (el) press(p.pointerId ?? 0, el, p.clientX, p.clientY);
  };
  const onUp = (e: Event) => release((e as PointerEvent).pointerId ?? 0, false);
  const onCancel = (e: Event) => release((e as PointerEvent).pointerId ?? 0, true);
  const onKey = (e: Event) => {
    const k = e as KeyboardEvent;
    if (k.repeat || (k.key !== "Enter" && k.key !== " ")) return;
    const el = pressable(k.target);
    // Space scrolls past a link; it does not press it.
    if (!el || (k.key === " " && el.tagName === "A")) return;
    press("key", el);
    release("key", false);
  };

  const passive = { capture: true, passive: true } as const;
  const events = [
    ["pointerdown", onDown],
    ["pointerup", onUp],
    ["pointercancel", onCancel],
    ["keydown", onKey],
  ] as const;
  for (const [name, fn] of events) root.addEventListener(name, fn, passive);
  const off = () => {
    for (const [name, fn] of events) root.removeEventListener(name, fn, passive);
    installed.delete(root);
  };
  installed.set(root, off);
  return off;
}

/* ---------- Busy, done, error ---------- */

export type PressState = "idle" | "busy" | "done" | "error";

/**
 * `run` moves a button through busy to done (the work really said yes) or error (it rejected, threw or answered
 * false). It hands back the work's own promise, so a caller may await it or leave it. A newer run owns the state.
 */
export function usePressState(): { state: PressState; run: <T>(work: () => T | PromiseLike<T>) => Promise<T> } {
  const [state, setState] = useState<PressState>("idle");
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);

  const run = useCallback(<T,>(work: () => T | PromiseLike<T>): Promise<T> => {
    const id = ++latest.current;
    clearTimeout(timer.current);
    setState("busy");
    const end = (next: "done" | "error") => {
      if (!mounted.current || latest.current !== id) return;
      setState(next);
      timer.current = setTimeout(() => setState("idle"), next === "done" ? PRESS_DONE_MS : PRESS_ERROR_MS);
    };
    let result: Promise<T>;
    try {
      result = Promise.resolve(work());
    } catch (err) {
      result = Promise.reject(err);
    }
    // The handlers below also mark a rejection as seen, so `void run(...)` is safe.
    void result.then(
      (value) => end(value === false ? "error" : "done"),
      () => end("error"),
    );
    return result;
  }, []);

  return { state, run };
}

/**
 * A button's words through the four states. The busy and done words hold their room from the start (drawn unseen by
 * CSS, never DOM text), and the resting words' width is kept while they are away, so the button does not change width
 * under the finger.
 */
export function PressLabel({ state, busy, done, children }: { state: PressState; busy?: string; done?: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  // Nothing rises on the first draw, only on a change.
  const [moved, setMoved] = useState(false);
  if (state !== "idle" && !moved) setMoved(true);

  const rest = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (state === "idle") {
      el.style.minWidth = "";
      rest.current = el.offsetWidth;
    } else if (rest.current) el.style.minWidth = `${rest.current}px`;
  });

  useEffect(() => {
    if (state !== "error" || calmNow()) return;
    const button = ref.current?.closest("button, a");
    if (!button) return;
    play(button, [{ translate: "0" }, { translate: "-6px" }, { translate: "6px" }, { translate: "-6px" }, { translate: "6px" }, { translate: "0" }], {
      duration: 380,
      easing: "ease-in-out",
    });
  }, [state]);

  return (
    <span ref={ref} className={`press-label is-${state}${moved ? " is-moved" : ""}`} data-busy={busy} data-done={done} aria-live="polite">
      <span className="press-label__now" key={state}>
        {state === "busy" ? <span className="press-spinner" aria-hidden="true" /> : null}
        {state === "done" ? (
          <svg className="press-tick" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path pathLength="1" d="M3 8.6 6.4 12 13 4.8" />
          </svg>
        ) : null}
        {state === "busy" ? (busy ?? children) : state === "done" ? (done ?? children) : children}
      </span>
    </span>
  );
}

/* ---------- The send-off ---------- */

/** The place a send-off flies to: the first `data-send-target="name"` that is on screen (the sidebar or the tab bar). */
export function sendTarget(name: string): HTMLElement | null {
  const all = Array.from(document.querySelectorAll<HTMLElement>(`[data-send-target="${name}"]`));
  return all.find((el) => el.getBoundingClientRect().width > 0 && !el.closest("[inert]")) ?? null;
}

/**
 * Up to three small cards lift out of `from`, fan, and glide along a curve into `to`, which answers with one soft
 * pulse. Call it in the tap itself (the button's place is read at once). `delay` holds the cards back that long, so a
 * burst on the same button is seen first. Nothing happens when either end is missing or unseen, or under calm motion.
 */
export function sendOff(from: Element | null | undefined, to: Element | null | undefined, { cards = 3, delay = 0 }: { cards?: number; delay?: number } = {}): void {
  if (!from || !to || calmNow()) return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (!a.width || !a.height || !b.width || !b.height) return;
  const count = Math.min(3, Math.max(1, Math.round(cards)));
  const sx = a.left + a.width / 2;
  const sy = a.top + a.height / 2;
  const ex = b.left + b.width / 2;
  const ey = b.top + b.height / 2;

  const fly = () => {
    const layer = document.createElement("div");
    layer.className = "press-send";
    layer.setAttribute("aria-hidden", "true");
    document.body.appendChild(layer);

    const stagger = 40;
    const flight = SEND_OFF_MS - (count - 1) * stagger;
    // The card in front is drawn last, so it lies on top of the two it fans from.
    const spreads = count === 3 ? [-1, 1, 0] : count === 2 ? [-0.6, 0.6] : [0];
    spreads.forEach((spread, i) => {
      const card = document.createElement("span");
      card.className = i === count - 1 ? "press-send__card press-send__card--front" : "press-send__card";
      layer.appendChild(card);
      // Where the card stands after lifting out, and the bow of its path from there.
      const lx = sx + spread * 18;
      const ly = sy - 34 + Math.abs(spread) * 5;
      const cx = (lx + ex) / 2;
      const cy = Math.max(12, Math.min(ly, ey) - Math.min(140, 36 + Math.abs(ex - lx) * 0.14));
      const at = (x: number, y: number, turn: number, size: number) => `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${turn}deg) scale(${size})`;
      const lift = 0.28;
      const frames: Keyframe[] = [
        { offset: 0, transform: at(sx, sy, 0, 0.45), opacity: 0 },
        { offset: lift, transform: at(lx, ly, spread * 13, 1), opacity: 1 },
      ];
      for (let step = 1; step <= 8; step++) {
        const s = step / 8;
        // Slow out of the fan, quick in the middle, soft into the target.
        const t = s * s * (3 - 2 * s);
        const u = 1 - t;
        frames.push({
          offset: lift + (1 - lift) * s,
          transform: at(u * u * lx + 2 * u * t * cx + t * t * ex, u * u * ly + 2 * u * t * cy + t * t * ey, spread * 13 * u, 1 - 0.68 * t),
          opacity: s > 0.85 ? (1 - s) / 0.15 : 1,
        });
      }
      play(card, frames, { duration: flight, delay: i * stagger, fill: "both" });
    });

    setTimeout(() => {
      layer.remove();
      if (!to.isConnected || !(to instanceof HTMLElement)) return;
      play(to, [{ scale: "1" }, { scale: "1.07", offset: 0.4 }, { scale: "1" }], { duration: 360, easing: EASE_OUT });
      light(to);
    }, SEND_OFF_MS);
  };
  if (delay > 0) setTimeout(fly, delay);
  else fly();
}

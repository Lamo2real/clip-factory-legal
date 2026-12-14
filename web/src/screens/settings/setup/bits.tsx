// Small pieces the setup steps share: words with the platform's own button names in bold, Copy chips, and the
// clipboard helpers (which work without clipboard permission through a select-and-copy fallback).
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../../components/Icon.tsx";
import { ActGlyph } from "../../../components/ui.tsx";
import { burst, type ConfettiLook } from "../../../lib/confetti.ts";
import { calmNow, DRAW_TOKENS } from "../../../lib/drawIn.tsx";
import { useAction } from "../../../lib/motion.ts";

/** How long a success tick draws before the confetti joins it: 60 % of its draw (strokes lead, MOTION-SPEC). */
export const TICK_LEAD_MS = DRAW_TOKENS["--dur-draw"] * 0.6;

/**
 * The celebration's order: the tick draws in first, then the confetti bursts (`burst` itself stays off under calm
 * motion). `wait` is anything that comes before the tick starts (a card lifting in). If the owner has moved to another
 * page in that wait, the confetti is dropped, so it never bursts over the next page. Returns a cancel for callers that
 * can clear it on unmount. `look` "pixel" is the pixel burst of a Settings win (§79, a platform connected); the default
 * stays the ribbon confetti for every other caller.
 */
export function burstAfterTick(
  origin?: { x: number; y: number } | (() => { x: number; y: number } | undefined),
  amount?: number,
  wait = 0,
  look: ConfettiLook = "ribbon",
): () => void {
  const go = () => burst(typeof origin === "function" ? origin() : origin, amount, { look });
  if (calmNow()) {
    go();
    return () => {};
  }
  const at = typeof location === "undefined" ? "" : location.pathname;
  const t = setTimeout(() => {
    if (typeof location !== "undefined" && location.pathname !== at) return;
    go();
  }, wait + TICK_LEAD_MS);
  return () => clearTimeout(t);
}

/** "Press **Create**." with the platform's button names in bold, exactly as on the platform. */
export function Rich({ text }: { text: string }): ReactNode {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return parts.map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : <Fragment key={i}>{p}</Fragment>));
}

/** Copies text. Tries the Clipboard API, then a hidden select-all + copy, which needs no permission. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the old way */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    area.style.inset = "0 auto auto 0";
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Reads what the owner copied, or null when the browser does not allow it (they then paste by hand). */
export async function readClipboard(): Promise<string | null> {
  try {
    if (!navigator.clipboard?.readText) return null;
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

/** A label and a value in mono, with one big Copy button. Shows a bone "Copied!" for a moment. ``quiet`` gives the
 * button the ghost look for a card whose one vermilion button is something else (Money, §25.7). */
export function CopyChip({ label, value, quiet = false }: { label: string; value: string | null; quiet?: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const valueRef = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const act = useAction("copy");
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    if (value === null) return;
    // The ghost copy slides off at the tap; the check and "Copied!" follow only when it worked.
    act.play();
    const ok = await copyText(value);
    if (!ok) act.fail();
    if (!ok && valueRef.current) {
      // Last resort: select the words so the owner can copy them by hand.
      const range = document.createRange();
      range.selectNodeContents(valueRef.current);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    setState(ok ? "copied" : "failed");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2400);
  }

  return (
    <div className={`copy-chip${quiet ? " is-quiet" : ""}${state === "copied" ? " is-copied" : ""}`}>
      <span className="copy-chip__text">
        <span className="copy-chip__label">{label}</span>
        <code className="copy-chip__value" ref={valueRef}>
          {value ?? "Loading…"}
        </code>
      </span>
      <button
        type="button"
        className="copy-chip__btn"
        onClick={() => void copy()}
        aria-disabled={value === null || undefined}
        aria-label={state === "copied" ? `${label} copied` : `Copy ${label}`}
        data-act="copy"
      >
        <ActGlyph act={act}>
          <Icon name={state === "copied" ? "check" : "copy"} size={18} />
        </ActGlyph>
        <span aria-live="polite">{state === "copied" ? "Copied!" : state === "failed" ? "Selected: copy it" : "Copy"}</span>
      </button>
    </div>
  );
}

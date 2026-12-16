// Copying to the clipboard, the same way everywhere: the Clipboard API, then the old select-all + copy (it needs no
// permission). useCopy is the Copy button's state: "Copied!" for a moment, the act motion and sound, and when copying
// fails the words are selected so the owner can copy them by hand.
import { useEffect, useRef, useState, type RefObject } from "react";
import { useAction } from "./motion.ts";

/** How long "Copied!" (or "Selected: copy it") shows before the button says Copy again. */
export const COPIED_MS = 2400;

/**
 * Copies text. Tries the Clipboard API, then (unless `apiOnly`) a hidden select-all + copy, which needs no permission.
 * Ask and Help use `apiOnly`: when the clipboard says no they show the words instead, which reads better than a copy
 * the owner cannot see happen.
 */
export async function copyText(text: string, { apiOnly = false }: { apiOnly?: boolean } = {}): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    if (apiOnly) return false;
  }
  if (apiOnly) return false;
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

/** Selects the words in `el`, for the owner to copy by hand. */
function selectWords(el: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

export type CopyState = "idle" | "copied" | "failed";

/**
 * A Copy button's state. `copy(value)` plays the act at the tap, copies, and says Copied! or, when copying fails,
 * selects `valueRef`'s words (when given) and says so; either goes back to idle after COPIED_MS.
 */
export function useCopy(valueRef?: RefObject<HTMLElement | null>) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const act = useAction("copy");
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy(value: string | null) {
    if (value === null) return;
    act.play();
    const ok = await copyText(value);
    if (!ok) {
      act.fail();
      if (valueRef?.current) selectWords(valueRef.current);
    }
    setState(ok ? "copied" : "failed");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), COPIED_MS);
  }
  return { state, act, copy };
}

// Which navigation the shell shows (CONTRACTS §100.3 when it lands, DESIGN_DIRECTION §6, ADR-167): chosen from the
// window's size AND its pointer, so a phone on its side keeps the tab bar and a short computer window gets the rail.
//   tabbar:  (max-width: 767px), (pointer: coarse) and (max-height: 500px)
//   rail:    768 to 1023 wide (not a phone on its side), or 1024 and up but 560 or less tall
//   sidebar: 1024 and up, and 561 or more tall
// This file only works it out; the shell writes it to <html data-nav> (the next package).
import { useSyncExternalStore } from "react";

export type NavClass = "tabbar" | "rail" | "sidebar";

export interface Viewport {
  width: number;
  height: number;
  /** A finger, not a mouse: `(pointer: coarse)`. */
  coarse: boolean;
}

export function navClassFor({ width, height, coarse }: Viewport): NavClass {
  if (width < 768 || (coarse && height <= 500)) return "tabbar";
  if (width < 1024 || height <= 560) return "rail";
  return "sidebar";
}

const COARSE = "(pointer: coarse)";

function viewport(): Viewport {
  const coarse = typeof matchMedia === "function" ? matchMedia(COARSE).matches : false;
  return { width: window.innerWidth, height: window.innerHeight, coarse };
}

/** The nav class as the last resize, rotation or pointer change left it: read on those, never on a render (reading
 * the window's size makes the browser work out the page's styles there and then, mid tap, §107). */
let known: NavClass | null = null;
const known_ = (): NavClass => (known ??= navClassFor(viewport()));

function subscribe(fn: () => void): () => void {
  const on = () => {
    known = navClassFor(viewport());
    fn();
  };
  window.addEventListener("resize", on);
  window.addEventListener("orientationchange", on);
  const mq = typeof matchMedia === "function" ? matchMedia(COARSE) : null;
  mq?.addEventListener?.("change", on);
  // (a change between the first read and this subscription)
  known = navClassFor(viewport());
  return () => {
    window.removeEventListener("resize", on);
    window.removeEventListener("orientationchange", on);
    mq?.removeEventListener?.("change", on);
  };
}

/** The nav class now, re-worked out on every resize, rotation and pointer change. */
export function useNavClass(): NavClass {
  return useSyncExternalStore(
    subscribe,
    known_,
    () => "sidebar",
  );
}

// Which navigation the shell shows (CONTRACTS §100.3 when it lands, DESIGN_DIRECTION §6, ADR-167): chosen from the
// window's size AND its pointer, so a phone on its side keeps the tab bar and a short computer window gets the rail.
//   tabbar:  (max-width: 767px), (pointer: coarse) and (max-height: 500px)
//   rail:    768 to 1023 wide (not a phone on its side), or 1024 and up but 560 or less tall
//   sidebar: 1024 and up, and 561 or more tall
// This file only works it out; the shell writes it to <html data-nav> (the next package).
import { useSyncExternalStore } from "react";

export type NavClass = "tabbar" | "rail" | "sidebar";

/** The same rules as CSS media queries, for stylesheets and the docs. */
export const NAV_QUERIES: Record<NavClass, string> = {
  tabbar: "(max-width: 767px), (pointer: coarse) and (max-height: 500px)",
  rail: "(min-width: 768px) and (max-width: 1023px) and (not ((pointer: coarse) and (max-height: 500px))), (min-width: 1024px) and (max-height: 560px)",
  sidebar: "(min-width: 1024px) and (min-height: 561px)",
};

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

function subscribe(fn: () => void): () => void {
  window.addEventListener("resize", fn);
  window.addEventListener("orientationchange", fn);
  const mq = typeof matchMedia === "function" ? matchMedia(COARSE) : null;
  mq?.addEventListener?.("change", fn);
  return () => {
    window.removeEventListener("resize", fn);
    window.removeEventListener("orientationchange", fn);
    mq?.removeEventListener?.("change", fn);
  };
}

/** The nav class now, re-worked out on every resize, rotation and pointer change. */
export function useNavClass(): NavClass {
  return useSyncExternalStore(
    subscribe,
    () => navClassFor(viewport()),
    () => "sidebar",
  );
}

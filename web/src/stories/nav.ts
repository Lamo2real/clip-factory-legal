// Which navigation Clips Funded draws (docs/CONTRACTS.md §101 S13, ADR-169): the same three as Clip Factory's shell, by
// the same name. Clip Factory's shell writes its choice on <html data-nav="tabbar | rail | sidebar"> (§98, made from
// the window's size and pointer); Clips Funded reads that one choice, never a media query of its own, so the two apps
// always draw the same nav and the shell's workspace switch is in the same place in both (§45.38 S1, S2). Until the
// shell writes it (an older shell, a test), the shell's own rule decides (lib/navClass.ts: size and pointer, so a phone
// on its side keeps the phone's bars).
import { useSyncExternalStore } from "react";
import { navClassFor } from "../lib/navClass.ts";

export type StNav = "tabbar" | "rail" | "sidebar";

/** A finger, not a mouse (lib/navClass.ts). */
const COARSE = "(pointer: coarse)";

/** The shell dispatches this on window right after it writes <html data-nav> (app/App.tsx). */
const NAV_EVENT = "cf:nav";

function isNav(v: string | undefined): v is StNav {
  return v === "tabbar" || v === "rail" || v === "sidebar";
}

/** The nav for this window, now. */
export function stNav(): StNav {
  if (typeof document === "undefined") return "tabbar";
  const set = document.documentElement.dataset.nav;
  if (isNav(set)) return set;
  if (typeof window === "undefined") return "tabbar";
  const coarse = typeof matchMedia === "function" && matchMedia(COARSE).matches;
  return navClassFor({ width: window.innerWidth, height: window.innerHeight, coarse });
}

function subscribe(fn: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  // The shell announces each choice it writes (app/App.tsx), so Clips Funded never watches <html> itself.
  window.addEventListener(NAV_EVENT, fn);
  const mq = typeof matchMedia === "function" ? matchMedia(COARSE) : null;
  mq?.addEventListener?.("change", fn);
  window.addEventListener("resize", fn);
  return () => {
    window.removeEventListener(NAV_EVENT, fn);
    mq?.removeEventListener?.("change", fn);
    window.removeEventListener("resize", fn);
  };
}

/** The nav for this window, followed as the window turns or is resized (and as the shell writes a new choice). */
export function useStNav(): StNav {
  return useSyncExternalStore(subscribe, stNav, () => "tabbar");
}

// Which navigation Clips Funded draws (docs/CONTRACTS.md §99.9, ADR-167): the same three as Clip Factory's shell, by
// the same name. Clip Factory's shell writes its choice on <html data-nav="tabbar | rail | sidebar"> (§98, made from
// the window's size and pointer); Clips Funded reads that one choice, never a media query of its own, so the two apps
// always draw the same nav and the shell's workspace switch is in the same place in both (§45.38 S1, S2). Until the
// shell writes it (an older shell, a test), the shell dock's own rule decides: the left column from 768 px, else the
// phone's bars.
import { useSyncExternalStore } from "react";

export type StNav = "tabbar" | "rail" | "sidebar";

/** The width from which the shell's dock draws the switch over the left column (app/WorkspaceDock.tsx WIDE). */
const WIDE = "(min-width: 768px)";

function isNav(v: string | undefined): v is StNav {
  return v === "tabbar" || v === "rail" || v === "sidebar";
}

/** The nav for this window, now. */
export function stNav(): StNav {
  if (typeof document === "undefined") return "tabbar";
  const set = document.documentElement.dataset.nav;
  if (isNav(set)) return set;
  return typeof matchMedia === "function" && matchMedia(WIDE).matches ? "sidebar" : "tabbar";
}

function subscribe(fn: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const mo = typeof MutationObserver === "function" ? new MutationObserver(fn) : null;
  mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["data-nav"] });
  const mq = typeof matchMedia === "function" ? matchMedia(WIDE) : null;
  mq?.addEventListener?.("change", fn);
  return () => {
    mo?.disconnect();
    mq?.removeEventListener?.("change", fn);
  };
}

/** The nav for this window, followed as the window turns or is resized (and as the shell writes a new choice). */
export function useStNav(): StNav {
  return useSyncExternalStore(subscribe, stNav, () => "tabbar");
}

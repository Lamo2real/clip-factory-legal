// The send-off for a video on its way (lib/press.tsx): small cards lift out of the tapped button and glide to
// Production in the menu (the sidebar or the tab bar). Decoration only: it never delays the tap, and it does
// nothing under calm motion or when the menu is not on screen.
import type { MouseEvent } from "react";
import { sendOff, sendTarget } from "../../lib/press.tsx";
import { storiesHref } from "../routes.ts";

export function sendToProduction(from: Element | null | undefined): void {
  if (!from) return;
  const href = storiesHref({ name: "production" });
  const inMenu = () => Array.from(document.querySelectorAll<HTMLElement>(`.stories-app nav a[href="${href}"]`)).find((el) => el.getBoundingClientRect().width > 0 && !el.closest("[inert]"));
  sendOff(from, sendTarget("production") ?? inMenu());
}

/** For a link: a plain tap sends the cards; a tap that opens a new tab or window sends nothing. */
export function sendOnTap(e: MouseEvent<Element>): void {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  sendToProduction(e.currentTarget);
}

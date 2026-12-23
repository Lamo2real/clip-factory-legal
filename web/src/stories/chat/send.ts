// The send-off for a video on its way (lib/press.tsx): small cards lift out of the tapped button and glide to
// Production in the menu (the sidebar or the tab bar). Only once the server said yes, never for a link that just opens
// a form. Decoration only: it never delays the tap, and it does nothing under calm motion or with no menu on screen.
import { sendOff, sendTarget } from "../../lib/press.tsx";
import { storiesHref } from "../routes.ts";

export function sendToProduction(from: Element | null | undefined): void {
  if (!from) return;
  const href = storiesHref({ name: "production" });
  const inMenu = () => Array.from(document.querySelectorAll<HTMLElement>(`.stories-app nav a[href="${href}"]`)).find((el) => el.getBoundingClientRect().width > 0 && !el.closest("[inert]"));
  sendOff(from, sendTarget("production") ?? inMenu());
}

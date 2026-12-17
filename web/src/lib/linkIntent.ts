// The pointer or the keyboard came to an in-app link (§73): the page it opens can start loading its code now, so the
// tap that follows does not wait for it. The app (App.tsx) says what to do; links only tell it the address.
let handler: ((href: string, hover: boolean) => void) | null = null;

export function onLinkIntent(fn: ((href: string, hover: boolean) => void) | null): void {
  handler = fn;
}

/** `hover`: the pointer only passed over it (code only; its calls wait for a press or the keyboard, so passing by asks the server nothing). */
export function linkIntent(href: string, hover = false): void {
  if (href.startsWith("/")) handler?.(href, hover);
}

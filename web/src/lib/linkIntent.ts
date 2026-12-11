// The pointer or the keyboard came to an in-app link (§73): the page it opens can start loading its code now, so the
// tap that follows does not wait for it. The app (App.tsx) says what to do; links only tell it the address.
let handler: ((href: string) => void) | null = null;

export function onLinkIntent(fn: ((href: string) => void) | null): void {
  handler = fn;
}

export function linkIntent(href: string): void {
  if (href.startsWith("/")) handler?.(href);
}

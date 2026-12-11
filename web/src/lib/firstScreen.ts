// Fetching ahead waits for the first screen (docs/CONTRACTS.md §73).
/**
 * Runs `fn` once the first screen has had the connection to itself (§73): the page has loaded, then a moment more for
 * its calls and covers, then the browser's next idle moment. Fetching ahead earlier slows the first screen on a slow
 * phone link (the browser is idle while it waits for the network, so an idle callback alone comes too soon).
 */
export function afterFirstScreen(fn: () => void): void {
  if (typeof window === "undefined") return;
  const idle = (window as Window & { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const go = () => setTimeout(() => (idle ? idle(fn, { timeout: 2000 }) : fn()), 1200);
  if (document.readyState === "complete") go();
  else window.addEventListener("load", go, { once: true });
}

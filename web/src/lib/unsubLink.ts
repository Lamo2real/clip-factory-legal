// The unsubscribe link at the bottom of every email opens /unsubscribe/<token> (docs/CONTRACTS.md §112). Opening it
// changes nothing (mail scanners open links): the page shows one big button, and the button unsubscribes at once.

export const UNSUB_PREFIX = "/unsubscribe/";

/** The token in an address like /unsubscribe/v1.abc.def, or null for any other address. */
export function unsubToken(pathname: string): string | null {
  const clean = pathname.replace(/\/+$/, "");
  if (!clean.startsWith(UNSUB_PREFIX)) return null;
  const raw = clean.slice(UNSUB_PREFIX.length);
  if (!raw || raw.includes("/")) return null;
  try {
    const token = decodeURIComponent(raw);
    return /^[A-Za-z0-9._~-]{1,200}$/.test(token) ? token : null;
  } catch {
    return null;
  }
}

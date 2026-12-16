// Clips Funded's own error sentences. The shared fallbacks (web/src/api/errors.ts, CONTRACTS §93 K1) name Clip
// Factory, so a Clips Funded screen never shows the other app's name (§45: the two apps stay apart). The server's own
// sentence still wins; only the fallbacks change.
import { ApiError } from "../../api/errors.ts";

export const STORIES_FALLBACK = {
  internal: "Something went wrong in Clips Funded. Try again in a moment.",
  bad_request: "Clips Funded couldn't use that. Check what you typed and try again.",
  network: "Clips Funded cannot be reached. Check your connection and try again.",
} as const;

/** An error built from a reply with no sentence of its own, in Clips Funded's words. */
export function inClipsFunded(base: ApiError, body: unknown): ApiError {
  const own = (body as { error?: { message?: unknown } } | null)?.error?.message;
  if (typeof own === "string" && own.trim()) return base;
  const words = base.code in STORIES_FALLBACK ? STORIES_FALLBACK[base.code as keyof typeof STORIES_FALLBACK] : null;
  return words ? new ApiError(base.status, base.code, words, base.field, base.retryAfter) : base;
}

export function storiesNetworkError(): ApiError {
  return new ApiError(0, "network", STORIES_FALLBACK.network);
}

/** A sentence the app wrote itself is short and ends like one; a developer message ("Failed to fetch") does not. */
const OWN_SENTENCE_MAX = 240;

/**
 * Any thrown value as one sentence the owner can read, on every Clips Funded screen alike: the server's own sentence;
 * a sentence the app throws on purpose (a plain Error, short and ending in . ! or ?); else `fallback`. A browser or
 * runtime error (TypeError, DOMException) never reaches the owner.
 */
export function errorSentence(e: unknown, fallback: string): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error && Object.getPrototypeOf(e) === Error.prototype) {
    const m = e.message.trim();
    if (m && m.length < OWN_SENTENCE_MAX && /[.!?]$/.test(m)) return m;
  }
  return fallback;
}

/** Any thrown value, as one sentence for a toast on a Clips Funded screen. */
export function friendlyMessage(e: unknown): string {
  return errorSentence(e, STORIES_FALLBACK.internal);
}

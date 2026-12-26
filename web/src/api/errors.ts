export type ErrorCode =
  | "bad_request"
  | "unauthorized"
  /** Signed in, but this account may not do that (403). */
  | "forbidden"
  | "not_found"
  | "conflict"
  | "too_large"
  | "not_implemented"
  | "internal"
  | "network"
  | "upload_failed"
  /** Switched off for this app (Content Rewards before its switch, §38.8). */
  | "unavailable"
  | "busy"
  /** The other site did not answer (§38.8). */
  | "platform_down"
  /** Many users (§109): the owner's screens, a paused account, a used-up month, a taken email, the day's invite cap. */
  | "owner_only"
  | "paused"
  | "job_limit"
  | "email_taken"
  | "daily_email_limit"
  /** The person left the owner's email list, so the app is paused for them until they join again (§112). */
  | "list_paused"
  /** The owner's Resume on someone who left the list (§112). */
  | "list_left"
  /** Sending emails is not set up yet (§112). */
  | "mail_not_ready";

/** A failed call, already carrying a sentence the owner can read. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  /** Which form field the problem is in, when the server says (`error.field`, e.g. "title"). */
  readonly field?: string;
  /** Seconds the server asks to wait before the same request again (`error.retryAfter`, §38.5). */
  readonly retryAfter?: number;

  constructor(status: number, code: ErrorCode, message: string, field?: string, retryAfter?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (field) this.field = field;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
  }
}

const FALLBACK: Record<ErrorCode, string> = {
  bad_request: "Clip Factory couldn't use that. Check what you typed and try again.",
  unauthorized: "Your sign-in has ended. Sign in again to continue.",
  forbidden: "This account can't do that. Sign in with the right account.",
  not_found: "That isn't here anymore. Go back and pick it again.",
  conflict: "That changed while you were looking. Pull down or reload the page, then try again.",
  too_large: "That file is too big. Pick a smaller one.",
  not_implemented: "That is not ready yet. It arrives in a later update.",
  internal: "Something went wrong in Clip Factory. Try again in a moment.",
  network: "Clip Factory cannot be reached. Check your connection and try again.",
  upload_failed: "The upload stopped before it finished. Try again.",
  unavailable: "That is not switched on for this app yet.",
  busy: "Busy right now. Try again in a moment.",
  platform_down: "The other site didn't answer. Try again in a minute.",
  owner_only: "Only the owner can do that.",
  paused: "Your account is paused for now.",
  job_limit: "You've used all your jobs for this month. They come back on the 1st.",
  email_taken: "Someone already has that email.",
  daily_email_limit: "Too many invites today. Try again tomorrow.",
  list_paused: "Clip Factory is paused for you because you left the email list.",
  list_left: "They left the list. They have to join again themselves.",
  mail_not_ready: "Sending needs one setup step first.",
};

const KNOWN = new Set<string>(Object.keys(FALLBACK));

function codeForStatus(status: number): ErrorCode {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 413) return "too_large";
  if (status === 501) return "not_implemented";
  if (status >= 400 && status < 500) return "bad_request";
  return "internal";
}

/**
 * Turns an HTTP status and (maybe) the contract's error envelope into an ApiError.
 * The server's message is used when present because the contract makes it a plain sentence for the owner.
 */
export function errorFromResponse(status: number, body: unknown): ApiError {
  const envelope = (body as { error?: { code?: unknown; message?: unknown; field?: unknown; retryAfter?: unknown } } | null)?.error;
  const rawCode = typeof envelope?.code === "string" ? envelope.code : "";
  const code: ErrorCode = KNOWN.has(rawCode) ? (rawCode as ErrorCode) : codeForStatus(status);
  const message =
    typeof envelope?.message === "string" && envelope.message.trim() ? envelope.message.trim() : FALLBACK[code];
  const field = typeof envelope?.field === "string" && /^[a-z]{1,40}$/i.test(envelope.field) ? envelope.field : undefined;
  const wait = envelope?.retryAfter;
  const retryAfter = typeof wait === "number" && Number.isFinite(wait) && wait >= 0 && wait <= 3600 ? wait : undefined;
  return new ApiError(status, code, message, field, retryAfter);
}

export function networkError(): ApiError {
  return new ApiError(0, "network", FALLBACK.network);
}

export function uploadError(status = 0): ApiError {
  return new ApiError(status, "upload_failed", FALLBACK.upload_failed);
}

/** Any thrown value, as one sentence for a toast. */
export function friendlyMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return FALLBACK.internal;
}

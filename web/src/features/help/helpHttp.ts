// The one JSON transport and error-envelope reader that Ask's two clients share (helpApi.ts: questions and status;
// askApi.ts: files, start, Stop and the search key). Each client keeps its own fetch with the owner's token, so
// asking never touches the shared api() client's caches, toasts or busy states.

/** One HTTP exchange: its status, Retry-After (seconds) and the parsed JSON body (null when there is none). */
export interface JsonHttp {
  status: number;
  retryAfter: number | null;
  body: unknown;
}

/** The longest wait the app accepts from the server, as api/errors.ts does (an hour). */
const RETRY_MAX_S = 3600;

/** A wait in seconds, or null when it is missing, not a number, zero or less, or longer than an hour. */
export function retrySeconds(raw: unknown): number | null {
  const n = typeof raw === "string" && raw.trim() ? Number(raw) : raw;
  return typeof n === "number" && Number.isFinite(n) && n > 0 && n <= RETRY_MAX_S ? n : null;
}

/** fetch against the API with the bearer token: never cached, never keepalive, aborted by `signal`. */
export function jsonTransport(baseUrl: string, fetcher: typeof fetch = (...a) => fetch(...a)) {
  return async (method: string, path: string, body: unknown, token: string | null, signal?: AbortSignal): Promise<JsonHttp> => {
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetcher(`${baseUrl}/v1${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      keepalive: false,
      ...(signal ? { signal } : {}),
    });
    const parsed: unknown = await res.json().catch(() => null);
    return { status: res.status, retryAfter: retrySeconds(res.headers.get("retry-after")), body: parsed };
  };
}

/** The API's error envelope (§5): `{error: {code, message, requestId?, retryAfter?}}`, with a top-level requestId too. */
export function envelopeOf(body: unknown): { code: string; message: string; requestId: string | null; retryAfter: number | null } {
  const e = (body as { error?: { code?: unknown; message?: unknown; requestId?: unknown; retryAfter?: unknown } } | null)?.error;
  const top = (body as { requestId?: unknown } | null)?.requestId;
  return {
    code: typeof e?.code === "string" ? e.code : "",
    message: typeof e?.message === "string" ? e.message : "",
    requestId: typeof e?.requestId === "string" ? e.requestId : typeof top === "string" ? top : null,
    retryAfter: typeof e?.retryAfter === "number" ? retrySeconds(e.retryAfter) : null,
  };
}

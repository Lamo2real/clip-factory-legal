export interface RuntimeConfig {
  region: string;
  userPoolId: string;
  userPoolClientId: string;
  apiUrl: string;
  /** WebSocket API for live updates (docs/CONTRACTS.md §4, §14.2). Absent in old configs: polling only. */
  wsUrl?: string;
  /**
   * The hooks API's OAuth base, `https://…/v1/oauth` (docs/CONTRACTS.md §17.9). Optional: the setup pages use it
   * only until GET /v1/setup answers with the exact return addresses.
   */
  oauthCallbackBase?: string;
  version: string;
}

/**
 * The whole UI runs on the in-memory API (npm run dev:mock, Playwright). Replaced at build time. `import.meta.env`
 * is undefined when plain Node loads this file (scripts/help-corpus.mjs reads the router), hence the `?.`.
 */
export const isMock = (import.meta.env as ImportMetaEnv | undefined)?.VITE_MOCK === "1";

const MOCK_CONFIG: RuntimeConfig = {
  region: "eu-north-1",
  userPoolId: "eu-north-1_mock",
  userPoolClientId: "mock",
  apiUrl: "mock://api",
  // Mock mode runs a fake socket on the in-memory store, so live updates can be seen and tested offline.
  wsUrl: "mock://live",
  version: "mock",
};

let current: RuntimeConfig | null = null;

function valid(c: Partial<RuntimeConfig> | null): c is RuntimeConfig {
  return !!c && !!c.region && !!c.userPoolId && !!c.userPoolClientId && !!c.apiUrl;
}

/** The last config.json, kept on this device so opening the app does not wait for it (§72). */
const KEPT_CONFIG = "cf.config";

/** The parts that say which servers to talk to: when they change, the app starts again on the new ones. */
const where = (c: RuntimeConfig) => JSON.stringify([c.region, c.userPoolId, c.userPoolClientId, c.apiUrl, c.wsUrl ?? null, c.oauthCallbackBase ?? null]);

function keptConfig(): RuntimeConfig | null {
  try {
    const raw = localStorage.getItem(KEPT_CONFIG);
    const c = raw ? (JSON.parse(raw) as Partial<RuntimeConfig>) : null;
    return valid(c) ? { ...c, version: c.version ?? "" } : null;
  } catch {
    return null;
  }
}

/**
 * Opens the connections the first calls need (the API and the sign-in service), so their handshakes happen while the
 * app is still starting.
 */
function preconnect(c: RuntimeConfig): void {
  if (typeof document === "undefined") return;
  for (const url of [c.apiUrl, `https://cognito-idp.${c.region}.amazonaws.com`]) {
    try {
      const origin = new URL(url).origin;
      if (document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) continue;
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = origin;
      link.crossOrigin = "anonymous";
      document.head.appendChild(link);
    } catch {
      /* not a URL */
    }
  }
}

/**
 * Opening the app (§72): with a copy of config.json kept on this device the app starts from it at once and reads the
 * file behind; if the servers in it changed, the app starts again on the new ones. Without a copy, as loadConfig.
 */
export async function startConfig(fetcher: typeof fetch = fetch): Promise<RuntimeConfig> {
  if (isMock) return (current = MOCK_CONFIG);
  const kept = keptConfig();
  if (!kept) return loadConfig(fetcher);
  current = kept;
  preconnect(kept);
  void fetchConfig(fetcher)
    .then((fresh) => {
      // Once per new value: if the copy could not be saved (storage full), the app must not start again and again.
      if (where(fresh) === where(kept)) return;
      const once = "cf.configReloaded";
      try {
        if (sessionStorage.getItem(once) === where(fresh)) return;
        sessionStorage.setItem(once, where(fresh));
      } catch {
        return;
      }
      location.reload();
    })
    .catch(() => undefined);
  return kept;
}

/** CloudFront serves /config.json (written at deploy time, never cached). */
export async function loadConfig(fetcher: typeof fetch = fetch): Promise<RuntimeConfig> {
  if (isMock) return (current = MOCK_CONFIG);
  current = await fetchConfig(fetcher);
  preconnect(current);
  return current;
}

async function fetchConfig(fetcher: typeof fetch): Promise<RuntimeConfig> {
  const res = await fetcher("/config.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`config.json ${res.status}`);
  const body = (await res.json()) as Partial<RuntimeConfig>;
  if (!valid(body)) throw new Error("config.json is missing fields");
  const wsUrl = typeof body.wsUrl === "string" && /^wss:\/\/[^\s?#]+$/.test(body.wsUrl) ? body.wsUrl.replace(/\/+$/, "") : undefined;
  const oauthCallbackBase =
    typeof body.oauthCallbackBase === "string" && /^https:\/\/[^\s?#]+\/oauth\/?$/.test(body.oauthCallbackBase)
      ? body.oauthCallbackBase.replace(/\/+$/, "")
      : undefined;
  const out: RuntimeConfig = { ...body, apiUrl: body.apiUrl.replace(/\/+$/, ""), wsUrl, oauthCallbackBase, version: body.version ?? "" };
  try {
    localStorage.setItem(KEPT_CONFIG, JSON.stringify(out));
  } catch {
    // Private mode or full: never start from an old copy that could not be replaced.
    try {
      localStorage.removeItem(KEPT_CONFIG);
    } catch {
      /* storage switched off */
    }
  }
  return out;
}

export function config(): RuntimeConfig {
  if (!current) throw new Error("config not loaded");
  return current;
}

// Signing the helper in to Clip Factory as the owner (docs/CONTRACTS.md §3).
//
// The owner signs in once, in the helper's own Chrome window (cli.js setup). The helper copies that sign-in's
// refresh token into the login keychain and removes it from the page, so only the helper keeps refreshing it
// (rotation is on: each refresh returns a new refresh token, which replaces the stored one). Refreshing uses
// Cognito's GetTokensFromRefreshToken, the call Amplify uses for this app client (infra/modules/auth/main.tf).
//
// launchd starts a new process every minute, and a spent refresh token is good for only 10 seconds more (the retry
// grace period), so (§119): the access token is kept in the Keychain until 2 minutes before it ends, a swap whose
// reply is lost is sent again inside those seconds, the new refresh token is saved before anything uses the reply,
// and token.lock lets only one process swap at a time.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import { event, log } from "./notify.js";
import { APP_URL, KEYCHAIN_SERVICE, SECRETS_DIR, SECURITY, TOKEN_LOCK } from "./paths.js";
import { HELD_CODES, isWindows } from "./platform.js";
import { dpapiStore } from "./secrets.js";

const run = promisify(execFile);
// On Windows the items are DPAPI files (secrets.js); everything else here is the same.
const windowsStore = isWindows() ? dpapiStore(SECRETS_DIR) : null;
const ACCOUNT = "refresh-token";
const ACCESS_ACCOUNT = "access-token"; // {token, savedAt, until, app, signIn}
const REFUSED = /NotAuthorized|InvalidParameter|UserNotFound|RefreshTokenReuse/i;
// shortMs: one try; longMs: the last one, so a slow link still gets an answer; no try starts after windowMs (the
// grace period is 10 s); savePauseMs: between Keychain writes; lockMs: how long to wait for another process's swap.
const TIMING = Object.freeze({
  shortMs: 3000,
  longMs: 15_000,
  windowMs: 8000,
  pauseMs: [300, 700, 1500, 2000],
  savePauseMs: [200, 1000, 3000, 10_000],
  lockMs: 60_000,
});
const LOCK_STALE_MS = 5 * 60_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const digest = (text) => createHash("sha256").update(text).digest("hex");

export class SignInNeeded extends Error {
  constructor(message = "Sign your Mac in to Clip Factory again (run the setup on your Mac).") {
    super(message);
  }
}

export async function appConfig(fetchImpl = fetch) {
  const res = await fetchImpl(`${APP_URL}/config.json`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Clip Factory's config did not load (${res.status}).`);
  const c = await res.json();
  for (const k of ["region", "userPoolClientId", "apiUrl"]) {
    if (!c[k]) throw new Error(`Clip Factory's config has no ${k}.`);
  }
  return c;
}

/** The item; null when there is none; undefined when the Keychain could not be read (locked, no answer). */
async function readItem(account) {
  if (windowsStore) return windowsStore.read(account);
  try {
    const { stdout } = await run(SECURITY, ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", account, "-w"]);
    return stdout.trim() || null;
  } catch (e) {
    return e.code === 44 ? null : undefined; // 44: macOS's "no such item"
  }
}

async function writeItem(account, value) {
  if (windowsStore) {
    await windowsStore.write(account, value).catch((e) => {
      throw new Error(`Windows did not take it (${e.code ?? "no answer"}).`);
    });
    return;
  }
  try {
    await run(SECURITY, ["add-generic-password", "-U", "-s", KEYCHAIN_SERVICE, "-a", account, "-w", value]);
  } catch (e) {
    // Node's own message quotes the whole command line, token included: it must never reach a log.
    throw new Error(`The Keychain did not take it (${e.code ?? "no answer"}).`);
  }
}

async function deleteItem(account) {
  try {
    if (windowsStore) return await windowsStore.remove(account);
    await run(SECURITY, ["delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", account]);
  } catch {
    // nothing stored
  }
}

export const readRefreshToken = () => readItem(ACCOUNT);
export const saveRefreshToken = (token) => writeItem(ACCOUNT, token);

/** A rotated token the Keychain has not taken yet: {token, from}, ``from`` being the spent one still stored. */
let unsaved = null;

/** Writes it, again and again for a while. False: still only in memory. */
async function keepRefreshToken(token, pauses) {
  for (let i = 0; ; i++) {
    try {
      await saveRefreshToken(token);
      return true;
    } catch (e) {
      if (i >= pauses.length) return false;
      log("signin.save_retry", { error: e.message });
      await sleep(pauses[i]);
    }
  }
}

/** The refresh token to spend next: a held one that still isn't stored, else the Keychain's. */
async function currentRefreshToken() {
  const stored = await readRefreshToken();
  if (!unsaved) return stored;
  if (stored === undefined) return unsaved.token; // a failed read says nothing: keep it
  if (stored !== unsaved.from) {
    unsaved = null; // signed in again since, or signed out
    return stored;
  }
  const { token } = unsaved;
  if (await keepRefreshToken(token, [])) unsaved = null;
  return token;
}

/**
 * The last try before a process ends, and a held token with it: every command calls this on its way out. False: the
 * Keychain never took it. Never throws.
 */
export async function saveHeld({ timing = {} } = {}) {
  if (!unsaved) return true;
  const times = { ...TIMING, ...timing };
  try {
    await withTokenLock(async () => {
      for (let i = 0; unsaved; i++) {
        await currentRefreshToken(); // writes it, unless signed out or in again since
        if (!unsaved || i >= times.savePauseMs.length) break;
        await sleep(times.savePauseMs[i]);
      }
    }, times.lockMs);
  } catch (e) {
    log("signin.save_retry", { error: String(e.message || e) });
  }
  if (unsaved) log("signin.not_kept", { reason: "The helper stopped before the Keychain took the new sign-in." });
  return !unsaved;
}

/** The kept access token, when it is this sign-in's and this app's and still has time on it. */
async function keptAccess(config, refresh, stale) {
  let kept;
  try {
    kept = JSON.parse(await readItem(ACCESS_ACCOUNT));
  } catch {
    return null;
  }
  const now = Date.now();
  const good =
    kept?.token &&
    kept.token !== stale &&
    kept.app === `${config.region}/${config.userPoolClientId}` &&
    kept.signIn === digest(refresh) &&
    now >= kept.savedAt && // the clock went back: how old it is can't be told
    now < kept.until &&
    kept.until - kept.savedAt <= 900_000;
  // expiresIn as tokenSource reads it: it takes 2 minutes off.
  return good ? { token: kept.token, expiresIn: Math.round((kept.until - now) / 1000) + 120 } : null;
}

async function keepAccess(config, refresh, token, expiresIn) {
  const savedAt = Date.now();
  const until = savedAt + Math.max(0, Math.min(expiresIn, 900) - 120) * 1000;
  const app = `${config.region}/${config.userPoolClientId}`;
  try {
    await writeItem(ACCESS_ACCOUNT, JSON.stringify({ token, savedAt, until, app, signIn: digest(refresh) }));
  } catch (e) {
    log("signin.cache_failed", { error: e.message }); // the next tick just swaps again
  }
}

/** token.lock around ``fn``: every command that swaps or replaces the sign-in, `status` included (no run.lock). */
async function withTokenLock(fn, waitMs = TIMING.lockMs) {
  fs.mkdirSync(path.dirname(TOKEN_LOCK), { recursive: true });
  // The pid is written first and linked into place, so the lock never exists without it.
  const mine = `${TOKEN_LOCK}.${process.pid}.${Math.random().toString(36).slice(2)}`;
  fs.writeFileSync(mine, String(process.pid), { mode: 0o600 });
  try {
    const until = performance.now() + waitMs;
    for (;;) {
      try {
        fs.linkSync(mine, TOKEN_LOCK);
        break;
      } catch (e) {
        // Windows can say "held" instead of "exists" while another process lets the lock go.
        if (e.code !== "EEXIST" && !(isWindows() && HELD_CODES.has(e.code))) throw e;
      }
      if (lockIsStale()) fs.rmSync(TOKEN_LOCK, { force: true });
      else if (performance.now() > until) throw new Error("The helper's sign-in is busy. Try again in a minute.");
      else await sleep(50);
    }
    try {
      return await fn();
    } finally {
      fs.rmSync(TOKEN_LOCK, { force: true });
    }
  } finally {
    fs.rmSync(mine, { force: true });
  }
}

function lockIsStale() {
  try {
    const pid = Number(fs.readFileSync(TOKEN_LOCK, "utf8"));
    if (Date.now() - fs.statSync(TOKEN_LOCK).mtimeMs > LOCK_STALE_MS) return true; // a pid used again after a restart
    process.kill(pid, 0);
    return false;
  } catch (e) {
    return e.code === "ESRCH";
  }
}

/** A new sign-in from setup: the old one's access token goes with it. */
export const saveSignIn = (token) =>
  withTokenLock(async () => {
    unsaved = null;
    await deleteItem(ACCESS_ACCOUNT);
    await saveRefreshToken(token);
  });

export const forgetRefreshToken = () =>
  withTokenLock(async () => {
    unsaved = null;
    await deleteItem(ACCESS_ACCOUNT);
    await deleteItem(ACCOUNT);
  });

/** Explicit setup only, under run.lock. Check before opening Chrome so a temporary outage leaves both sessions alone. */
export async function signedInForSetup(config, fetchImpl = fetch) {
  try {
    await freshTokens(config, fetchImpl, { force: true });
    return true;
  } catch (error) {
    if (error instanceof SignInNeeded) return false;
    throw error;
  }
}

/** An access token from a real swap (setup: proves the new sign-in works and rotates it once). */
export async function accessToken(config, fetchImpl = fetch) {
  return (await freshTokens(config, fetchImpl, { force: true })).token;
}

/**
 * The access token for a whole tick, or any run longer than one token (24 Nov 2026: a tick that waits 20 minutes for
 * a TikTok login sent 401s from minute 15, so its beats and its stop never reached Clip Factory). ``get()`` renews
 * it 2 minutes before it runs out; ``renew(stale)`` after a 401, unless a newer one is already there. One refresh
 * at a time: each refresh rotates the refresh token, so two at once would spend the same one twice.
 * @param {(stale?: string) => Promise<{token: string, expiresIn: number}>} fetchTokens freshTokens(config, fetch,
 *   {stale}) (a fake in tests); ``stale`` is a token that got a 401, so the kept one is not handed out again
 */
export function tokenSource(fetchTokens, now = () => Date.now()) {
  let token = null;
  let until = 0;
  let pending = null;
  const refresh = (stale) => {
    pending ||= fetchTokens(stale)
      .then((fresh) => {
        token = fresh.token;
        until = now() + Math.max(60, (Number(fresh.expiresIn) || 900) - 120) * 1000;
        return token;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };
  return {
    get: () => (token && now() < until ? Promise.resolve(token) : refresh()),
    renew: (stale) => {
      if (token && token !== stale && now() < until) return Promise.resolve(token);
      // A renewal already on its way may still bring the refused one (the kept token): then once more.
      return pending ? pending.then((t) => (t === stale ? refresh(stale) : t)) : refresh(stale);
    },
  };
}

const notSignedIn = () => new SignInNeeded("Your Mac isn't signed in to Clip Factory yet. Run the setup on your Mac.");

/**
 * An access token and how long it has (seconds): the kept one, else one swap of the refresh token. ``force``: always
 * swap. ``stale``: a token that got a 401.
 */
export async function freshTokens(config, fetchImpl = fetch, { force = false, stale, timing = {} } = {}) {
  const times = { ...TIMING, ...timing };
  const usable = async () => {
    const refresh = await currentRefreshToken();
    if (!refresh) throw notSignedIn();
    return { refresh, kept: force || unsaved ? null : await keptAccess(config, refresh, stale) };
  };
  // A held (unsaved) token is only written under the lock.
  const first = unsaved ? null : await usable();
  if (first?.kept) return first.kept;
  return withTokenLock(async () => {
    const { refresh, kept } = await usable(); // another process may have swapped while this one waited
    if (kept) return kept;
    const result = await swap(config, fetchImpl, refresh, times);
    // Saved before anything else uses the reply: the one just spent dies in 10 seconds.
    let saved = true;
    if (result.RefreshToken && result.RefreshToken !== refresh) {
      saved = await keepRefreshToken(result.RefreshToken, times.savePauseMs);
      if (saved) unsaved = null;
      else {
        // ``from``: what the Keychain still holds, known without reading it (that read can fail too).
        unsaved = { token: result.RefreshToken, from: unsaved ? unsaved.from : refresh };
        event("signin_not_saved", { account: "clips", reason: "The Keychain did not take the new Clip Factory sign-in." });
      }
    }
    if (!result.AccessToken) throw new SignInNeeded();
    const expiresIn = Number(result.ExpiresIn) || 900;
    if (saved) await keepAccess(config, result.RefreshToken || refresh, result.AccessToken, expiresIn);
    return { token: result.AccessToken, expiresIn };
  }, times.lockMs);
}

/**
 * GetTokensFromRefreshToken. A lost reply (network error, timeout, unreadable body, 5xx) is asked for again with the
 * same token while Cognito still takes it; a refusal never is.
 */
async function swap(config, fetchImpl, refresh, times) {
  // Both clocks: one stands still while the Mac sleeps, the other can be set.
  const began = [Date.now(), performance.now()];
  const elapsed = () => Math.max(Date.now() - began[0], performance.now() - began[1]);
  for (let i = 0; ; i++) {
    const pause = times.pauseMs[i];
    const last = pause === undefined || elapsed() + times.shortMs + pause >= times.windowMs;
    let failure;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(new Error("Clip Factory's sign-in took too long.")), last ? times.longMs : times.shortMs);
    try {
      const res = await fetchImpl(`https://cognito-idp.${config.region}.amazonaws.com/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-amz-json-1.1",
          "X-Amz-Target": "AWSCognitoIdentityProviderService.GetTokensFromRefreshToken",
        },
        body: JSON.stringify({ ClientId: config.userPoolClientId, RefreshToken: refresh }),
        signal: abort.signal,
      });
      const body = await res.json().catch(() => null);
      if (res.ok && body) return body.AuthenticationResult || {};
      const type = String(body?.__type || "");
      if (!res.ok && REFUSED.test(type)) throw new SignInNeeded();
      failure = new Error(`Clip Factory's sign-in did not answer (${res.status} ${type}).`);
      if (!res.ok && res.status < 500) throw failure;
    } catch (e) {
      if (e instanceof SignInNeeded || e === failure) throw e;
      failure = e;
    } finally {
      clearTimeout(timer);
    }
    if (pause === undefined) throw failure;
    await sleep(pause);
    if (elapsed() >= times.windowMs) throw failure;
    log("signin.retry", { error: String(failure.message || failure) });
  }
}

// The sign-in survives a bad network, a stalled Mac and a new process every minute (§119). Offline: a fake Cognito
// (fetch) and a fake Keychain tool; nothing touches the real Keychain or ~/Library.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test as anyTest } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

// Mac and Linux only: its stand-in for macOS's security tool is a #!/bin/sh script, which Windows can't run.
// Windows keeps these items with DPAPI instead (windows.test.js).
const test = (title, fn) => anyTest(title, { skip: process.platform === "win32" && "Mac/Linux only: fakes a Mac shell tool" }, fn);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cf-sign-in-kept-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const security = path.join(dir, "security");
// One file per Keychain account (item-<account>). fail-<account> holds how many writes are still to fail;
// noread-<account> makes reads fail as a locked Keychain does (not 44, which means "no such item").
fs.writeFileSync(security, `#!/bin/sh
cd "$(dirname "$0")" || exit 1
cmd=$1; account=; value=
while [ $# -gt 0 ]; do
  case "$1" in
    -a) account=$2; shift ;;
    -w) [ $# -gt 1 ] && value=$2 ;;
  esac
  shift
done
case "$cmd" in
  find-generic-password)
    [ -e "noread-$account" ] && exit 36
    cat "item-$account" 2>/dev/null || exit 44 ;;
  add-generic-password)
    n=$(cat "fail-$account" 2>/dev/null || echo 0)
    if [ "$n" -gt 0 ]; then echo $((n - 1)) > "fail-$account"; exit 1; fi
    printf '%s' "$value" > "item-$account" ;;
  delete-generic-password) rm "item-$account" 2>/dev/null || exit 44 ;;
  *) exit 44 ;;
esac
`, { mode: 0o700 });
process.env.CF_TT_SECURITY = security;
process.env.CF_TT_BASE = path.join(dir, "base");

const auth = await import("../src/auth.js");
const { freshTokens, saveHeld, saveSignIn, forgetRefreshToken, signedInForSetup, tokenSource, SignInNeeded } = auth;

const config = { userPoolClientId: "client-a", region: "test" };
const item = (name) => path.join(dir, name);
const stored = (account = "refresh-token") => (fs.existsSync(item(`item-${account}`)) ? fs.readFileSync(item(`item-${account}`), "utf8") : null);
// Short waits, so a test never sits through the real ones.
const timing = { shortMs: 40, longMs: 200, windowMs: 2000, pauseMs: [5, 5, 5], savePauseMs: [5, 5, 5] };

/** A fake Cognito: each entry of ``script`` answers one request; after them, every request rotates. */
function cognito(...script) {
  const sent = [];
  let n = 0;
  const rotate = () => {
    n += 1;
    return Response.json({ AuthenticationResult: { AccessToken: `access-${n}`, RefreshToken: `refresh-${n}`, ExpiresIn: 900 } });
  };
  const fetchImpl = async (_url, options) => {
    sent.push(JSON.parse(options.body).RefreshToken);
    const next = script.shift();
    return next ? next(options) : rotate();
  };
  return { sent, fetchImpl };
}
const offline = () => {
  throw new TypeError("fetch failed");
};
const hangs = ({ signal }) =>
  new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
const broken = () => new Response("<html>", { status: 200 });
const status = (code, type) => () => Response.json({ __type: type }, { status: code });
const call = (server, options = {}, conf = config) => freshTokens(conf, server.fetchImpl, { timing, ...options });

beforeEach(async () => {
  for (const f of fs.readdirSync(dir)) if (/^(item|fail|noread)-/.test(f)) fs.rmSync(item(f));
  await saveSignIn("refresh-0");
});

test("the access token is reused between ticks: one swap, not one per minute", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const server = cognito();
  assert.equal((await call(server)).token, "access-1");
  t.mock.timers.setTime(1_000_000 + 12 * 60_000);
  const again = await call(server);
  assert.equal(again.token, "access-1");
  assert.equal(again.expiresIn, 180); // what is left, as tokenSource counts it
  assert.equal(server.sent.length, 1);
  t.mock.timers.setTime(1_000_000 + 13 * 60_000);
  assert.equal((await call(server)).token, "access-2");
  assert.deepEqual(server.sent, ["refresh-0", "refresh-1"]);
});

test("a clock that jumped back does not keep the token", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 10_000_000 });
  const server = cognito();
  await call(server);
  t.mock.timers.setTime(9_000_000);
  assert.equal((await call(server)).token, "access-2");
});

test("another app config or another sign-in never gets the kept token", async () => {
  const server = cognito();
  await call(server);
  assert.equal((await call(server, {}, { ...config, userPoolClientId: "client-b" })).token, "access-2");
  fs.writeFileSync(item("item-refresh-token"), "someone-else");
  assert.equal((await call(server, {}, { ...config, userPoolClientId: "client-b" })).token, "access-3");
});

test("a new setup and signing out clear the kept token", async () => {
  await call(cognito());
  assert.ok(stored("access-token"));
  await saveSignIn("refresh-new");
  assert.equal(stored("access-token"), null);
  await call(cognito());
  await forgetRefreshToken();
  assert.equal(stored("access-token"), null);
  assert.equal(stored(), null);
});

test("a 401 renews the kept token", async () => {
  const server = cognito();
  await call(server);
  const tokens = tokenSource((stale) => call(server, { stale }));
  assert.equal(await tokens.get(), "access-1");
  assert.equal(await tokens.renew("access-1"), "access-2");
  assert.equal(server.sent.length, 2);
});

test("setup still checks the saved sign-in with a real refresh", async () => {
  const server = cognito();
  await call(server);
  assert.equal(await signedInForSetup(config, server.fetchImpl), true);
  assert.equal(server.sent.length, 2);
});

test("the kept token is only in the Keychain, never in a file or a log", async () => {
  await call(cognito());
  const base = process.env.CF_TT_BASE;
  for (const f of fs.readdirSync(base, { recursive: true })) {
    const file = path.join(base, f);
    if (fs.statSync(file).isFile()) assert.doesNotMatch(fs.readFileSync(file, "utf8"), /access-1|refresh-1/);
  }
});

for (const [name, failure] of [
  ["a network error", offline],
  ["a timeout", hangs],
  ["an unreadable body", broken],
  ["a 500", status(500, "InternalErrorException")],
]) {
  test(`${name} is retried at once with the same token`, async () => {
    const server = cognito(failure);
    assert.equal((await call(server)).token, "access-1");
    assert.deepEqual(server.sent, ["refresh-0", "refresh-0"]);
    assert.equal(stored(), "refresh-1");
  });
}

test("retries stop, the error is told and the sign-in is kept", async () => {
  const server = cognito(offline, offline, offline, offline);
  await assert.rejects(call(server), /fetch failed/);
  assert.equal(server.sent.length, 4);
  assert.equal(stored(), "refresh-0");
});

test("no retry starts after the grace period window", async () => {
  const server = cognito(hangs, hangs, hangs, hangs);
  await assert.rejects(call(server, { timing: { ...timing, windowMs: 30, longMs: 40 } }));
  assert.equal(server.sent.length, 1);
});

for (const [code, type] of [
  [400, "NotAuthorizedException"],
  [400, "RefreshTokenReuseException"],
  [429, "TooManyRequestsException"],
]) {
  test(`a definite refusal (${type}) is never retried`, async () => {
    const server = cognito(status(code, type));
    await assert.rejects(call(server));
    assert.equal(server.sent.length, 1);
    assert.equal(stored(), "refresh-0");
  });
}

test("a Keychain write that fails is tried again", async () => {
  fs.writeFileSync(item("fail-refresh-token"), "2");
  assert.equal((await call(cognito())).token, "access-1");
  assert.equal(stored(), "refresh-1");
});

test("a Keychain that keeps refusing: the new token is held, told, and saved as soon as it can be", async () => {
  fs.writeFileSync(item("fail-refresh-token"), "4");
  const server = cognito();
  assert.equal((await call(server)).token, "access-1");
  assert.equal(stored(), "refresh-0");
  assert.equal(stored("access-token"), null);
  const events = fs.readFileSync(path.join(process.env.CF_TT_BASE, "events.log"), "utf8");
  assert.match(events, /signin_not_saved/);
  assert.doesNotMatch(events, /refresh-1/);
  // The same process swaps again: with the held token, never the spent one.
  assert.equal((await call(server)).token, "access-2");
  assert.deepEqual(server.sent, ["refresh-0", "refresh-1"]);
  assert.equal(stored(), "refresh-2");
});

/** A swap whose new token the Keychain refuses: it is left held in this process. */
async function holdOne(server, meanwhile = () => {}) {
  fs.writeFileSync(item("fail-refresh-token"), "4");
  await call({
    fetchImpl: async (url, options) => {
      meanwhile();
      return server.fetchImpl(url, options);
    },
  });
  assert.equal(stored(), "refresh-0");
}

test("a held token is saved before the process ends", async () => {
  await holdOne(cognito());
  fs.writeFileSync(item("fail-refresh-token"), "2");
  assert.equal(await saveHeld({ timing }), true);
  assert.equal(stored(), "refresh-1");
});

test("a Keychain that still refuses at the end is logged, and nothing is thrown", async () => {
  await holdOne(cognito());
  fs.writeFileSync(item("fail-refresh-token"), "99");
  assert.equal(await saveHeld({ timing }), false);
  assert.match(fs.readFileSync(path.join(process.env.CF_TT_BASE, "helper.log"), "utf8"), /signin\.not_kept/);
});

test("a held token never undoes a sign-out or a newer sign-in", async () => {
  await holdOne(cognito());
  fs.rmSync(item("item-refresh-token")); // uninstall, from another process
  await saveHeld({ timing });
  assert.equal(stored(), null);
  await saveSignIn("refresh-0");
  await holdOne(cognito());
  fs.writeFileSync(item("item-refresh-token"), "newer");
  await saveHeld({ timing });
  assert.equal(stored(), "newer");
});

test("a Keychain read that fails does not drop the held token", async () => {
  const server = cognito();
  await holdOne(server);
  fs.writeFileSync(item("noread-refresh-token"), "");
  fs.writeFileSync(item("fail-refresh-token"), "99");
  assert.equal((await call(server)).token, "access-2");
  assert.deepEqual(server.sent, ["refresh-0", "refresh-1"]);
  fs.rmSync(item("noread-refresh-token"));
  fs.rmSync(item("fail-refresh-token"));
  await saveHeld({ timing });
  assert.equal(stored(), "refresh-2");
});

test("nor one that fails while the new token is being refused", async () => {
  const server = cognito();
  await holdOne(server, () => fs.writeFileSync(item("noread-refresh-token"), ""));
  fs.rmSync(item("noread-refresh-token"));
  await call(server);
  assert.deepEqual(server.sent, ["refresh-0", "refresh-1"]);
  assert.equal(stored(), "refresh-2");
});

// The command line itself, all faked: Keychain, network, folder, home. `status` opens no browser.
test("a command saves a held token before it exits", async () => {
  const fake = path.join(dir, "fake-net.mjs");
  fs.writeFileSync(fake, `
    const real = setTimeout;
    globalThis.setTimeout = (fn, ms, ...rest) => real(fn, Math.min(ms, 20), ...rest);
    globalThis.fetch = async (url) => {
      const u = String(url);
      if (u.endsWith("/config.json")) return Response.json({ region: "test", userPoolClientId: "client-a", apiUrl: "https://api.invalid" });
      if (u.includes("cognito-idp")) return Response.json({ AuthenticationResult: { AccessToken: "a", RefreshToken: "refresh-1", ExpiresIn: 900 } });
      if (u.endsWith("/workspaces")) return Response.json({ workspaces: [] });
      return Response.json({ queue: [] });
    };
  `);
  // The swap's write and its 4 retries fail; only a last try at the end can keep the token.
  fs.writeFileSync(item("fail-refresh-token"), "5");
  const cli = path.join(import.meta.dirname, "..", "src", "cli.js");
  const env = { ...process.env, HOME: dir, CF_TT_APP_URL: "https://app.invalid" };
  await promisify(execFile)(process.execPath, ["--import", pathToFileURL(fake).href, cli, "status"], { env });
  assert.equal(stored(), "refresh-1");
});

test("two swaps at once spend the token once", async () => {
  const server = cognito();
  const [a, b] = await Promise.all([call(server), call(server)]);
  assert.equal(a.token, b.token);
  assert.deepEqual(server.sent, ["refresh-0"]);
});

test("a lock left by a dead process does not block; a live one does", async () => {
  const lock = path.join(process.env.CF_TT_BASE, "token.lock");
  fs.writeFileSync(lock, "999999999");
  assert.equal((await call(cognito())).token, "access-1");
  fs.rmSync(item("item-access-token"));
  fs.writeFileSync(lock, String(process.pid));
  const server = cognito();
  await assert.rejects(call(server, { timing: { ...timing, lockMs: 100 } }), /busy/);
  assert.equal(server.sent.length, 0);
  fs.rmSync(lock);
});

test("a refused sign-in is still asked for again", async () => {
  await assert.rejects(call(cognito(status(400, "NotAuthorizedException"))), SignInNeeded);
});

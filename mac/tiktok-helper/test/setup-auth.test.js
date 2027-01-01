import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test as anyTest } from "node:test";

// Mac and Linux only: its stand-in for macOS's security tool is a #!/bin/sh script, which Windows can't run.
// Windows keeps these items with DPAPI instead (windows.test.js).
const test = (title, fn) => anyTest(title, { skip: process.platform === "win32" && "Mac/Linux only: fakes a Mac shell tool" }, fn);

// Exercise the real refresh and rotation path with a private stand-in for the credential store and no network.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cf-setup-auth-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const saved = path.join(dir, "saved");
const security = path.join(dir, "security");
fs.writeFileSync(security, `#!/bin/sh
cd "$(dirname "$0")" || exit 1
case "$*" in *access-token*) exit 44 ;; esac # only the refresh token here (the kept one: sign-in-kept.test.js)
case "$1" in
  find-generic-password) cat saved ;;
  add-generic-password) for arg do value=$arg; done; printf '%s' "$value" > saved ;;
  *) exit 44 ;;
esac
`, { mode: 0o700 });
process.env.CF_TT_SECURITY = security;
process.env.CF_TT_BASE = path.join(dir, "base"); // the swap lock, never ~/Library
const { signedInForSetup } = await import("../src/auth.js");
const config = { userPoolClientId: "test-client", region: "test" };
const read = () => fs.readFileSync(saved, "utf8");

test("first setup asks for sign-in without attempting a refresh", async () => {
  assert.equal(await signedInForSetup(config, () => assert.fail("unexpected request")), false);
});

test("setup verifies a saved sign-in and keeps the rotated refresh token", async () => {
  fs.writeFileSync(saved, "old");
  const valid = await signedInForSetup(config, async (_, options) => {
    assert.deepEqual(JSON.parse(options.body), { ClientId: "test-client", RefreshToken: "old" });
    return Response.json({ AuthenticationResult: { AccessToken: "access", RefreshToken: "new" } });
  });
  assert.equal(valid, true);
  assert.equal(read(), "new");
});

for (const type of ["NotAuthorizedException", "RefreshTokenReuseException", "UserNotFoundException"]) {
  test(`setup requests a new sign-in on ${type} even with a stored token`, async () => {
    fs.writeFileSync(saved, "stale");
    assert.equal(await signedInForSetup(config, async () => Response.json({ __type: type }, { status: 400 })), false);
    assert.equal(read(), "stale");
  });
}

test("a network or service failure stops setup without prompting or replacing the saved sign-in", async () => {
  fs.writeFileSync(saved, "kept");
  const offline = new Error("offline");
  await assert.rejects(signedInForSetup(config, async () => { throw offline; }), (error) => error === offline);
  await assert.rejects(signedInForSetup(config, async () => new Response("unavailable", { status: 503 })), /503/);
  assert.equal(read(), "kept");
});

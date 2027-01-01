// 1.4.0 (§110): the helper tells Clip Factory which TikTok it is signed in to; a handle that is someone else's stops it.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "cf-register-test-"));
process.env.CF_TT_BASE = base;
delete process.env.CF_TT_DOWNLOADS;

const { ApiError } = await import("../src/api.js");
const { registerHandle } = await import("../src/run.js");
const paths = await import("../src/paths.js");

const fakeApi = (answer) => {
  const seen = [];
  return {
    seen,
    registerAccount: async (handle) => {
      seen.push(handle);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
};

test("a handle is told once, then remembered", async () => {
  const api = fakeApi({ handle: "@kid.clips" });
  const state = {};
  assert.deepEqual(await registerHandle(api, state, "@Kid.Clips"), { ok: true });
  assert.deepEqual(await registerHandle(api, state, "@kid.clips"), { ok: true });
  assert.deepEqual(api.seen, ["@Kid.Clips"]);
  assert.equal(state.macRegistered, "kid.clips");
});

test("someone else's TikTok (409) is a refusal, and is told again next time", async () => {
  const api = fakeApi(new ApiError(409, "That TikTok account belongs to someone else.", "account_taken"));
  const state = {};
  const out = await registerHandle(api, state, "@lamo.clips");
  assert.equal(out.ok, false);
  assert.equal(out.taken, true);
  assert.equal(state.macRegistered, undefined);
});

test("an older Clip Factory (404) or no network is not a refusal: the helper goes on as before", async () => {
  assert.equal((await registerHandle(fakeApi(new ApiError(404, "nope")), {}, "@kid.clips")).ok, true);
  assert.equal((await registerHandle(fakeApi(new Error("offline")), {}, "@kid.clips")).ok, true);
  assert.equal((await registerHandle(fakeApi({}), {}, "not a handle")).ok, true);
});

test("the owner's Mac has no member file: videos go to Downloads, as before", () => {
  assert.equal(paths.IS_MEMBER, false);
  // A Windows PC keeps them in the helper's own folder (windows.test.js).
  const expected = process.platform === "win32" ? path.join(base, "videos") : path.join(os.homedir(), "Downloads");
  assert.equal(paths.DOWNLOADS, expected);
});

test("a saved Studio link can only complete the same account, device and attempt", async () => {
  const { pendingConfirmation } = await import("../src/run.js");
  const pendingDone = { link: "https://www.tiktok.com/@demo/video/1234567890123456789", counted: true, attempt: 2, device: "m" };
  const state = { device: "m", ledger: { c: { pendingDone } } };
  const lane = { kind: "clips", state, target: () => "@demo" };
  const job = { clipId: "c", attempt: 2 };
  assert.deepEqual(pendingConfirmation(lane, job), pendingDone);
  assert.equal(pendingConfirmation(lane, { ...job, attempt: 3 }), null);
  assert.equal(pendingConfirmation(lane, { ...job, clipId: "d" }), null);
  assert.equal(pendingConfirmation({ ...lane, target: () => "@other" }, job), null);
  assert.equal(pendingConfirmation({ ...lane, state: { ...state, device: "n" } }, job), null);
});

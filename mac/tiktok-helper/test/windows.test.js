// 1.5.0: the helper on a Windows PC. The choices are plain functions of the platform, so they are tested on any
// computer (with fake PowerShell). The last tests need real Windows (DPAPI, Chrome, the taskbar) and skip elsewhere,
// because those things don't exist there. Nothing here touches the installed helper.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "cf-windows-test-"));
process.env.CF_TT_BASE = base;
after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const platform = await import("../src/platform.js");
const { forPerson } = await import("../src/words.js");
const { dpapiStore, PROTECT, UNPROTECT } = await import("../src/secrets.js");
const { emptyState, readJson, writeJson } = await import("../src/store.js");
const { identity, screenFor, windowsPlatformVersion } = await import("../src/chrome.js");
const { selectAllKey, REASONS } = await import("../src/tiktok.js");
const { DIALOG_SCRIPT, windowsDialog } = await import("../src/login.js");
const { NOTIFY_SCRIPT, windowsNotify } = await import("../src/notify.js");
const { lockTooOld } = await import("../src/run.js");

const ENV = {
  LOCALAPPDATA: "C:\\Users\\kid\\AppData\\Local",
  ProgramFiles: "C:\\Program Files",
  "ProgramFiles(x86)": "C:\\Program Files (x86)",
  SystemRoot: "C:\\Windows",
};
const held = (code = "EPERM") => Object.assign(new Error(code), { code });

test("Windows keeps everything under LOCALAPPDATA, videos included; the Mac's folders are as before", () => {
  const folder = platform.baseFolder("win32", ENV, "C:\\Users\\kid");
  assert.equal(folder, "C:\\Users\\kid\\AppData\\Local\\Clip Factory TikTok");
  assert.equal(platform.downloadsFolder("win32", {}, "C:\\Users\\kid", folder, false), `${folder}\\videos`);
  assert.equal(platform.baseFolder("darwin", {}, "/h"), "/h/Library/Application Support/Clip Factory TikTok");
  assert.equal(platform.downloadsFolder("darwin", {}, "/h", "/b", false), "/h/Downloads");
  assert.equal(platform.downloadsFolder("darwin", {}, "/h", "/b", true), "/b/videos");
  for (const p of ["win32", "darwin"]) {
    assert.equal(platform.baseFolder(p, { CF_TT_BASE: "x" }, "h"), "x");
    assert.equal(platform.downloadsFolder(p, { CF_TT_DOWNLOADS: "y" }, "h", "b", false), "y");
  }
});

test("Chrome is found in Program Files, Program Files (x86) or LocalAppData", () => {
  const all = platform.windowsChromePaths(ENV);
  assert.equal(all.length, 3);
  assert.equal(all[0], "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
  assert.equal(platform.findWindowsChrome(ENV, (p) => p === all[2]), all[2]);
  assert.equal(platform.findWindowsChrome(ENV, () => false), all[0]);
});

test("Chrome's version is the folder beside chrome.exe; an update waiting for a restart is not it yet", () => {
  const exe = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  const readdir = () => ["99.0.1.1", "157.0.8103.80", "157.0.8103.100", "SetupMetrics", "chrome.exe"];
  assert.equal(platform.windowsChromeVersion(exe, { readdir, exists: () => false }), "157.0.8103.100");
  assert.equal(platform.windowsChromeVersion(exe, { readdir, exists: () => true }), "157.0.8103.80");
  assert.equal(platform.windowsChromeVersion(exe, { readdir: () => [], exists: () => false }), null);
  assert.equal(
    platform.windowsChromeVersion(exe, {
      readdir: () => {
        throw held("ENOENT");
      },
    }),
    null
  );
});

test("a Windows PC tells TikTok it is Windows, with a normal screen; the Mac's identity is unchanged", () => {
  const win = identity("157.0.8103.80", "win32", "10.0.26100");
  assert.match(win.userAgent, /\(Windows NT 10\.0; Win64; x64\).*Chrome\/157\.0\.0\.0 /);
  assert.equal(win.platform, "Win32");
  assert.equal(win.userAgentMetadata.platform, "Windows");
  assert.equal(win.userAgentMetadata.platformVersion, "19.0.0");
  assert.equal(win.userAgentMetadata.architecture, "x86");
  assert.equal(windowsPlatformVersion("10.0.19045"), "10.0.0");
  assert.equal(windowsPlatformVersion("10.0.22631"), "15.0.0");
  assert.deepEqual(screenFor("win32"), { width: 1920, height: 1080, scale: 1 });
  const mac = identity("157.0.8103.80", "darwin");
  assert.match(mac.userAgent, /Macintosh; Intel Mac OS X 10_15_7/);
  assert.equal(mac.platform, "MacIntel");
  assert.deepEqual([mac.userAgentMetadata.platform, mac.userAgentMetadata.platformVersion, mac.userAgentMetadata.architecture], ["macOS", "15.7.0", "arm"]);
  assert.deepEqual(screenFor("darwin"), { width: 1512, height: 982, scale: 2 });
});

test('a person on Windows reads "PC"; a clip\'s own words and everything else stay', () => {
  assert.equal(forPerson(REASONS.login, "win32"), "TikTok logged your PC out. Log in to TikTok again on your PC.");
  assert.equal(forPerson("“Big Mac”: Your Mac's helper. Tap Log in on my Mac.", "win32"), "“Big Mac”: Your PC's helper. Tap Log in on my PC.");
  assert.equal(forPerson("Macintosh MacIntel", "win32"), "Macintosh MacIntel");
  assert.equal(forPerson(REASONS.login, "darwin"), REASONS.login);
});

test("the device id says which computer it is", () => {
  assert.match(emptyState("win32").device, /^pc-[0-9a-f-]{36}$/);
  assert.match(emptyState("darwin").device, /^mac-[0-9a-f-]{36}$/);
});

test("select all is Control+A on Windows and Command+A on a Mac", () => {
  assert.equal(selectAllKey("win32"), "Control+A");
  assert.equal(selectAllKey("darwin"), "Meta+A");
});

test("a file antivirus holds for a moment is tried again; the Mac tries once, as before", () => {
  let tries = 0;
  const twice = () => {
    if (++tries < 3) throw held("EBUSY");
    return "ok";
  };
  assert.equal(platform.retryHeld(twice, { platform: "win32", sleep: () => {} }), "ok");
  tries = 0;
  assert.throws(() => platform.retryHeld(twice, { platform: "darwin", sleep: () => {} }), /EBUSY/);
  assert.equal(tries, 1);

  const file = path.join(base, "state.json");
  let renames = 0;
  const rename = (from, to) => {
    if (++renames < 3) throw held("EACCES");
    fs.renameSync(from, to);
  };
  writeJson(file, { a: 1 }, { platform: "win32", rename, sleep: () => {} });
  assert.deepEqual(readJson(file, null), { a: 1 });
  assert.equal(renames, 3);
  // Held for good: it fails loudly, so Post is never pressed on a ledger that isn't on disk.
  const never = () => {
    throw held();
  };
  assert.throws(() => writeJson(file, { a: 2 }, { platform: "win32", rename: never, sleep: () => {} }), /EPERM/);
  assert.deepEqual(readJson(file, null), { a: 1 });
});

test("on Windows a held ledger is never read as an empty one", () => {
  const file = path.join(base, "held.json");
  fs.writeFileSync(file, '{"a":1}');
  const read = fs.readFileSync;
  fs.readFileSync = () => {
    throw held("EBUSY");
  };
  try {
    assert.throws(() => readJson(file, "empty", { platform: "win32", sleep: () => {} }), /EBUSY/);
    assert.equal(readJson(file, "empty", { platform: "darwin" }), "empty");
  } finally {
    fs.readFileSync = read;
  }
  assert.equal(readJson(path.join(base, "no-such.json"), "empty", { platform: "win32" }), "empty");
});

test("an old lock is let go on Windows only (process ids come back quickly there)", () => {
  const now = Date.now();
  assert.equal(lockTooOld(now - 4 * 3600_000, now, "win32"), true);
  assert.equal(lockTooOld(now - 3600_000, now, "win32"), false);
  assert.equal(lockTooOld(now - 4 * 3600_000, now, "darwin"), false);
});

/** A PowerShell that "locks" by reversing the bytes; records every script and input. */
function fakePowerShell() {
  const calls = [];
  const run = async (script, { input }) => {
    calls.push({ script, input });
    return Buffer.from(input, "base64").reverse().toString("base64");
  };
  return { calls, run };
}

test("Windows secrets: one locked file each, through stdin only; missing is null, unreadable is undefined", async () => {
  const dir = path.join(base, "secrets-fake");
  const { calls, run } = fakePowerShell();
  const store = dpapiStore(dir, { run });
  const secret = 'pa"ss \'wörd\' $x `n 🔑';
  assert.equal(await store.read("tiktok-password"), null);
  await store.write("tiktok-password", secret);
  assert.deepEqual(fs.readdirSync(dir), ["tiktok-password.dpapi"]);
  assert.equal(fs.readFileSync(path.join(dir, "tiktok-password.dpapi"), "utf8").includes(platform.packText(secret)), false);
  assert.equal(await store.read("tiktok-password"), secret);
  assert.deepEqual(calls.map((c) => c.script), [PROTECT, UNPROTECT]);
  for (const c of calls) assert.equal(c.script.includes(secret) || c.script.includes(platform.packText(secret)), false);
  const broken = dpapiStore(dir, {
    run: async () => {
      throw new Error("no");
    },
  });
  assert.equal(await broken.read("tiktok-password"), undefined);
  await assert.rejects(broken.write("tiktok-password", "new"));
  assert.equal(await store.read("tiktok-password"), secret); // a failed write changes nothing
  await store.remove("tiktok-password");
  await store.remove("tiktok-password");
  assert.equal(await store.read("tiktok-password"), null);
  await assert.rejects(store.read("..\\x"));
});

test("the Windows login box: words go in as data, the password is masked, the answer comes back on stdout", async () => {
  const text = 'Password for TikTok\n\n"; Remove-Item x; "on your Mac';
  let seen;
  const answer = await windowsDialog(text, { hidden: true, title: "Password for TikTok" }, async (script, options) => {
    seen = { script, options };
    return platform.packText("s3cret ünd");
  });
  assert.equal(answer, "s3cret ünd");
  assert.equal(seen.script, DIALOG_SCRIPT);
  assert.equal(seen.script.includes("Remove-Item"), false);
  assert.match(seen.script, /UseSystemPasswordChar = \[bool\]\$d\.hidden/);
  const data = JSON.parse(platform.unpackText(seen.options.input));
  assert.deepEqual(data, { title: "Password for TikTok", text: 'Password for TikTok\n\n"; Remove-Item x; "on your PC', hidden: true });
  assert.equal(await windowsDialog("x", { title: "t" }, async () => ""), null); // Cancel
  assert.equal(
    await windowsDialog("x", { title: "t" }, async () => {
      throw new Error("no");
    }),
    null
  );
});

test('the Windows notification says "PC" and gets its words as data', async () => {
  let seen;
  await windowsNotify("Clip Factory needs you", `Sign your Mac in again. ${"x".repeat(400)}`, async (script, options) => {
    seen = { script, options };
  });
  assert.equal(seen.script, NOTIFY_SCRIPT);
  const data = JSON.parse(platform.unpackText(seen.options.input));
  assert.match(data.text, /^Sign your PC in again\./);
  assert.equal(data.text.length, 255);
});

test("keeping awake: caffeinate on a Mac; on Windows a hidden PowerShell that ends with the helper", () => {
  assert.deepEqual(platform.awakeCommand("darwin", 42), ["/usr/bin/caffeinate", ["-i", "-w", "42"]]);
  const [program, args] = platform.awakeCommand("win32", 42);
  assert.match(program, /powershell\.exe$/);
  const script = Buffer.from(args.at(-1), "base64").toString("utf16le");
  assert.match(script, /SetThreadExecutionState\(\[uint32\]2147483649\)/);
  assert.match(script, /Wait-Process -Id 42$/);
});

// --- real Windows only -------------------------------------------------------------------------------------------

const real = { skip: process.platform !== "win32" && "needs real Windows (DPAPI, Chrome, the taskbar)", timeout: 120_000 };

test("real DPAPI: unicode and quotes come back exactly; a missing item is null", real, async () => {
  const store = dpapiStore(path.join(base, "secrets-real"));
  const secret = 'pa"ss \'wörd\' $x `n 日本 🔑 \\';
  assert.equal(await store.read("refresh-token"), null);
  await store.write("refresh-token", secret);
  assert.equal(await store.read("refresh-token"), secret);
  assert.equal(fs.readFileSync(path.join(base, "secrets-real", "refresh-token.dpapi"), "utf8").includes(platform.packText(secret)), false);
});

test("real Chrome: the hidden one opens a page as Windows and quits", real, async () => {
  const chrome = await import("../src/chrome.js");
  const lane = { id: "test", profile: path.join(base, "chrome-real"), port: 9371 };
  const { browser, page } = await chrome.open(lane);
  try {
    await page.goto("data:text/html,<title>hello</title>");
    assert.equal(await page.title(), "hello");
    assert.equal(await page.evaluate(() => navigator.platform), "Win32");
    assert.match(await page.evaluate(() => navigator.userAgent), /Windows NT 10\.0/);
  } finally {
    await chrome.quit(browser, lane);
  }
  assert.equal(await chrome.running(lane), false);
});

test("real notification: it shows without throwing", real, async () => {
  await assert.doesNotReject(windowsNotify("Clip Factory", "A test from the helper."));
});

test("the trial pause the owner lifted does not come back on a PC; a Mac's default is as before", async () => {
  const { defaultTrial } = await import("../src/store.js");
  assert.equal(defaultTrial("win32"), null);
  assert.equal(defaultTrial("darwin"), 3);
});

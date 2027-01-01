// 1.5.0: the few places where Windows differs from the Mac. Every function takes the platform (and what it reads), so
// the Windows behaviour is unit tested on any computer. The Mac keeps its own code where it is.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const isWindows = (platform = process.platform) => platform === "win32";

/** The helper's own folder, the one thing that must never move. */
export function baseFolder(platform, env, home) {
  if (env.CF_TT_BASE) return env.CF_TT_BASE;
  if (isWindows(platform)) return path.win32.join(env.LOCALAPPDATA || path.win32.join(home, "AppData", "Local"), "Clip Factory TikTok");
  return path.posix.join(home, "Library", "Application Support", "Clip Factory TikTok");
}

/** Where videos wait. On Windows always the helper's own folder; on a Mac as before (Downloads, or a member's videos). */
export function downloadsFolder(platform, env, home, base, member) {
  if (env.CF_TT_DOWNLOADS) return env.CF_TT_DOWNLOADS;
  const p = isWindows(platform) ? path.win32 : path.posix;
  return isWindows(platform) || member ? p.join(base, "videos") : p.join(home, "Downloads");
}

/** Where Chrome is installed on Windows: for everyone (64 or 32 bit), or just for this person. */
export function windowsChromePaths(env) {
  return [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA]
    .filter(Boolean)
    .map((root) => path.win32.join(root, "Google", "Chrome", "Application", "chrome.exe"));
}

export function findWindowsChrome(env, exists = fs.existsSync) {
  const all = windowsChromePaths(env);
  return all.find((p) => exists(p)) || all[0] || "chrome.exe";
}

/**
 * chrome.exe --version prints nothing on Windows: the version is the folder beside it. The newest one, except while an
 * update waits for Chrome to restart (new_chrome.exe), when chrome.exe is still the one before. null when none.
 */
export function windowsChromeVersion(exe, { readdir = fs.readdirSync, exists = fs.existsSync } = {}) {
  try {
    const folder = path.win32.dirname(exe);
    const found = readdir(folder)
      .map(String)
      .filter((n) => /^\d+\.\d+\.\d+\.\d+$/.test(n))
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
    const waiting = exists(path.win32.join(folder, "new_chrome.exe"));
    return (waiting && found[1]) || found[0] || null;
  } catch {
    return null;
  }
}

// --- PowerShell ---------------------------------------------------------------------------------------------------

export function powershellPath(env = process.env) {
  return env.CF_TT_POWERSHELL || path.win32.join(env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

/** The script is always one of the helper's own fixed texts. Anything else goes in through stdin, as data. */
export const powershellArgs = (script) => [
  "-NoProfile",
  "-NonInteractive",
  "-EncodedCommand",
  Buffer.from(`$ProgressPreference = 'SilentlyContinue'\n$ErrorActionPreference = 'Stop'\n${script}`, "utf16le").toString("base64"),
];

/** Runs a script with ``input`` on stdin and resolves with stdout. A failure never quotes the input or the output. */
export function runPowerShell(script, { input = "", timeout = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(powershellPath(), powershellArgs(script), { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, timeout });
    const out = [];
    child.stdout.on("data", (d) => out.push(d));
    child.stdin.on("error", () => {});
    child.on("error", (e) => reject(new Error(`PowerShell did not start (${e.code ?? "no answer"}).`)));
    child.on("close", (code) =>
      code === 0 ? resolve(Buffer.concat(out).toString("utf8").trim()) : reject(new Error(`PowerShell did not answer (${code ?? "stopped"}).`))
    );
    child.stdin.end(input);
  });
}

/** Text as one stdin line: plain ASCII, so no console code page can spoil it. */
export const packText = (text) => Buffer.from(String(text), "utf8").toString("base64");
export const unpackText = (line) => Buffer.from(String(line).trim(), "base64").toString("utf8");

/** What keeps the computer from idle-sleeping until process ``pid`` ends: [program, arguments]. */
export function awakeCommand(platform, pid) {
  if (!isWindows(platform)) return ["/usr/bin/caffeinate", ["-i", "-w", String(pid)]];
  // ES_CONTINUOUS | ES_SYSTEM_REQUIRED, held by this PowerShell's thread until the helper is gone (crashed or not).
  const script = [
    `Add-Type -Namespace CF -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'`,
    "[CF.Power]::SetThreadExecutionState([uint32]2147483649) | Out-Null",
    `Wait-Process -Id ${Number(pid)}`,
  ].join("\n");
  return [powershellPath(), powershellArgs(script)];
}

// --- files that antivirus may hold for a moment ---------------------------------------------------------------------

export const HELD_CODES = new Set(["EPERM", "EACCES", "EBUSY"]);
const sleepSync = (ms) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** ``fn``, tried again for a few seconds while Windows says the file is held. On a Mac: once, as before. */
export function retryHeld(fn, { platform = process.platform, pauses = [50, 100, 200, 400, 800, 1600], sleep = sleepSync } = {}) {
  for (let i = 0; ; i++) {
    try {
      return fn();
    } catch (e) {
      if (!isWindows(platform) || !HELD_CODES.has(e.code) || i >= pauses.length) throw e;
      sleep(pauses[i]);
    }
  }
}

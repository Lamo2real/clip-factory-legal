// Telling the owner: a Mac notification, and one line in events.log (which the Claude sessions watch and relay).
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { BASE, EVENTS, LOG } from "./paths.js";
import { isWindows, packText, retryHeld, runPowerShell } from "./platform.js";
import { forPerson } from "./words.js";

const run = promisify(execFile);
// Apple events go through Claude's helper app when it is there (it holds the permissions); else plain osascript.
const AEOSA = path.join(os.homedir(), ".claude-control", "aeosa");

// Secrets the helper holds in memory (the saved TikTok password). Nothing it writes or sends may contain them.
const SECRETS = new Set();
export function addSecret(value) {
  if (typeof value === "string" && value.length >= 3) SECRETS.add(value);
}
/** ``text`` with every secret replaced by •••. */
// Each secret as written plainly and as it looks inside JSON (quotes and backslashes escaped).
const forms = (s) => [...new Set([s, JSON.stringify(s).slice(1, -1)])];
export function scrub(text) {
  let out = String(text);
  for (const s of SECRETS) for (const f of forms(s)) out = out.split(f).join("•••");
  return out;
}
export function holdsSecret(text) {
  const t = String(text);
  for (const s of SECRETS) for (const f of forms(s)) if (t.includes(f)) return true;
  return false;
}

function quote(s) {
  return `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** A Windows notification from the taskbar, with no extra module. Its words arrive on stdin, as data. */
export const NOTIFY_SCRIPT = [
  "Add-Type -AssemblyName System.Windows.Forms, System.Drawing",
  "$d = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())) | ConvertFrom-Json",
  "$icon = New-Object Windows.Forms.NotifyIcon",
  "$icon.Icon = [Drawing.SystemIcons]::Information",
  "$icon.Visible = $true",
  "$icon.ShowBalloonTip(10000, $d.title, $d.text, 'Info')",
  "Start-Sleep -Seconds 8",
  "$icon.Dispose()",
].join("\n");

/** Throws when Windows would not show it (notify() below never does). ``powershell`` is a fake in tests. */
export async function windowsNotify(title, text, powershell = runPowerShell) {
  // Windows cuts off at these lengths, and an empty one is an error.
  const cut = (s, n) => forPerson(scrub(s), "win32").slice(0, n) || " ";
  await powershell(NOTIFY_SCRIPT, { input: packText(JSON.stringify({ title: cut(title, 63), text: cut(text, 255) })), timeout: 30_000 });
}

export async function notify(title, text) {
  if (isWindows()) {
    await windowsNotify(title, text).catch(() => {}); // events.log still has it
    return;
  }
  const script = `display notification ${quote(scrub(text))} with title ${quote(scrub(title))}`;
  const tool = fs.existsSync(AEOSA) ? AEOSA : "/usr/bin/osascript";
  try {
    await run(tool, ["-e", script], { timeout: 10_000 });
  } catch {
    // A missed notification never stops a post; events.log still has it.
  }
}

export function log(message, fields = {}) {
  fs.mkdirSync(BASE, { recursive: true });
  const line = scrub(JSON.stringify({ at: new Date().toISOString(), message, ...fields }));
  retryHeld(() => fs.appendFileSync(LOG, line + "\n"));
  if (process.env.CF_TT_VERBOSE) console.log(line);
}

/** Stops, posts and sign-in problems: what someone has to read. */
export function event(kind, fields = {}) {
  fs.mkdirSync(BASE, { recursive: true });
  const line = scrub(JSON.stringify({ at: new Date().toISOString(), kind, ...fields }));
  retryHeld(() => fs.appendFileSync(EVENTS, line + "\n"));
  log(`event.${kind}`, fields);
}

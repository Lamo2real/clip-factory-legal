// Background uploads run silently. Helper alerts are independent of the interactive control indicator.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { notify } from "./notify.js";
import { IS_MEMBER } from "./paths.js";
import { isWindows } from "./platform.js";

const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const CONTROL = process.env.CF_TT_CONTROL || path.join(os.homedir(), ".claude-control");
const STATE = () => path.join(CONTROL, "state.txt");
const LAST_STEP = () => path.join(CONTROL, "last-step");
const APP = () => path.join(CONTROL, "Claude In Control.app");
const AEOSA = () => path.join(CONTROL, "aeosa");

function readState() {
  try {
    const [mode = "off", message = ""] = fs.readFileSync(STATE(), "utf8").split("\n");
    return { mode: mode.trim() || "off", message: message.trim() };
  } catch {
    return { mode: "off", message: "" };
  }
}

function writeState(mode, message = "") {
  fs.writeFileSync(STATE(), `${mode}\n${message}\n`);
}

async function appRunning() {
  try {
    await run("/usr/bin/pgrep", ["-q", "ClaudeInControl"]);
    return true;
  } catch {
    return false;
  }
}

function quote(s) {
  return `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

async function notifyStep(step) {
  const script = `display notification ${quote(step)} with title "Clip Factory is posting on TikTok" subtitle "Your Mac's helper is in control"`;
  const tool = fs.existsSync(AEOSA()) ? AEOSA() : "/usr/bin/osascript";
  try {
    await run(tool, ["-e", script], { timeout: 10_000 });
  } catch {
    // the frame is the sign; a missed notification never stops anything
  }
}

/** Standalone helper alerts never claim control of the screen. The text is an argument, not AppleScript. */
export function ask(message, launch = spawn, platform = process.platform) {
  if (isWindows(platform)) {
    // No frame app on Windows: a notification (notify.js says "PC").
    void notify("Clip Factory needs you", message);
    return () => {};
  }
  const say = path.join(CONTROL, "say.sh");
  if (!fs.existsSync(say)) {
    // A person's own Mac has no frame app (§110): the one thing it can do is say so in a Mac notification.
    if (IS_MEMBER) void notify("Clip Factory needs you", message);
    return () => {};
  }
  try {
    const script = [
      "on run argv",
      "with timeout of 660 seconds",
      'display alert "Clip Factory needs you" message (last item of argv) buttons {"OK"} default button "OK" giving up after 600',
      "end timeout",
      "end run",
    ].join("\n");
    const child = launch("/usr/bin/osascript", ["-e", script, "--", message], { detached: true, stdio: "ignore" });
    child.on("error", () => {}); // The event log keeps the reason if the alert cannot open.
    child.unref();
    // Close only this alert if the helper finishes first.
    return () => {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // already answered
      }
    };
  } catch {
    return () => {};
  }
}

/** The yellow frame (the owner's turn) while ``fn`` runs, then the frame as it was before. */
export async function yourTurn(message, fn) {
  const before = readState();
  if (frameAvailable()) {
    writeState("yourturn", message);
    if (!(await appRunning())) await run("/usr/bin/open", ["-g", APP()]).catch(() => {});
  }
  try {
    return await fn();
  } finally {
    if (frameAvailable()) {
      if (before.mode === "control" || before.mode === "yourturn") writeState(before.mode, before.message);
      else writeState("off", "");
    }
  }
}

/** Is the frame there to be shown? (No frame app: the helper does not post.) */
export function frameAvailable() {
  return !isWindows() && fs.existsSync(APP());
}

/**
 * A normal run shows nothing on the owner's screen. The owner, 22 Nov 2026: "it should not appear on my screen it
 * should allow me to work like normal in parallel" (this replaced his earlier red-frame rule for the helper). So the
 * run's "frame" is silent: no frame, no notification, no sound. Only an interactive yourTurn shows the yellow frame.
 */
export function frame() {
  return {
    async on() {
      return true;
    },
    async step() {},
    async done() {},
    async off() {},
    get shown() {
      return true;
    },
  };
}

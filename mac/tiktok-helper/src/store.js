// The helper's small files: state.json (device id, ledger, pacing) and settings.json. Written atomically (temp file,
// then rename), so a crash mid-write never leaves half a ledger: the ledger is what stops a second press of Post.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { BASE, SETTINGS, STATE } from "./paths.js";
import { HELD_CODES, isWindows, retryHeld } from "./platform.js";

export function defaultTrial(platform = process.platform) {
  return isWindows(platform) ? null : 3;
}

export const DEFAULT_SETTINGS = Object.freeze({
  // The owner's trial (22 Nov 2026): the first 3 posts, then a pause until their views are checked. null = no limit.
  // The owner has lifted it since, so a Windows PC (1.5.0) starts without one.
  trialLimit: defaultTrial(),
  // The owner (22 Nov): TikTok follows auto-posting. A run's own clips go at once (this small gap between them), one
  // backlog clip ("Send these to my Mac") goes this long after each run, and a clip he uploads goes at once, first.
  autoSpacingMinutes: 1,
  backlogAfterRunMinutes: 30,
  onDemandSpacingMinutes: 1,
  // A local pause (cli.js off). The Settings switch in Clip Factory is the main off switch.
  paused: false,
});

/** ``held``: how platform.js retryHeld waits while Windows antivirus has the file (tests). */
export function readJson(file, fallback, held = {}) {
  try {
    return JSON.parse(retryHeld(() => fs.readFileSync(file, "utf8"), held));
  } catch (e) {
    // Windows, still held: never the fallback, which would start an empty ledger (or an unpaused helper).
    if (isWindows(held.platform) && HELD_CODES.has(e.code)) throw e;
    return fallback;
  }
}

export function writeJson(file, value, held = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  // Windows antivirus can hold the file for a moment. It must still land: the ledger is what stops a second press.
  retryHeld(() => (held.rename || fs.renameSync)(tmp, file), held);
}

export function loadSettings() {
  return { ...DEFAULT_SETTINGS, ...readJson(SETTINGS, {}) };
}

export function saveSettings(patch) {
  const next = { ...loadSettings(), ...patch };
  writeJson(SETTINGS, next);
  return next;
}

/** Clip Factory learns which computer this is from the start of the device id: "mac-" or "pc-". */
export function emptyState(platform = process.platform) {
  return { device: `${isWindows(platform) ? "pc" : "mac"}-${crypto.randomUUID()}`, ledger: {}, posted: [], lastPressedAt: null, lastBacklogAt: null };
}

export function loadState() {
  fs.mkdirSync(BASE, { recursive: true });
  const state = readJson(STATE, null);
  if (state && state.device) return { ledger: {}, posted: [], lastPressedAt: null, ...state };
  const fresh = emptyState();
  writeJson(STATE, fresh);
  return fresh;
}

export function saveState(state) {
  writeJson(STATE, state);
}

/** Records a step for a clip in the ledger and saves at once (the ledger must be on disk before Post is pressed). */
export function remember(state, clipId, fields) {
  state.ledger[clipId] = { ...(state.ledger[clipId] || {}), ...fields, at: new Date().toISOString() };
  saveState(state);
  return state.ledger[clipId];
}

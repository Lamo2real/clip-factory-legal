// "Only the first time": a celebration or a teaching cue that plays once per device, ever (§79). Each key is kept
// as "cf.seen.<key>" in localStorage. When storage is unavailable (a private window that refuses it) it falls back to
// this page's memory, so the moment still plays only once per visit. The older keys (markHit, cf.viral.celebrated)
// keep their own names and are not moved here.
const PREFIX = "cf.seen.";
const memory = new Set<string>();

/** Whether `key` was already seen on this device (it does not mark it). */
export function wasSeen(key: string): boolean {
  if (memory.has(key)) return true;
  try {
    return localStorage.getItem(PREFIX + key) !== null;
  } catch {
    return false;
  }
}

/** True the first time ever for `key` (and marks it seen), false every time after. */
export function seenOnce(key: string): boolean {
  if (wasSeen(key)) return false;
  memory.add(key);
  try {
    localStorage.setItem(PREFIX + key, "1");
  } catch {
    // Storage refused: the memory above keeps it to once per visit.
  }
  return true;
}

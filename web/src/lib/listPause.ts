// A person who left the owner's email list is paused (docs/CONTRACTS.md §111): every call but the list's own answers 403
// `list_paused`. The first such answer is announced here, and the app shows its kind screen with one button instead of
// the pages. Joining again clears it. Nothing about the person is kept here.

const listeners = new Set<() => void>();
let paused = false;

export function listPaused(): boolean {
  return paused;
}

/** Calls `fn` when the pause starts or ends. Returns the way to stop. */
export function onListPause(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function set(next: boolean) {
  if (paused === next) return;
  paused = next;
  for (const fn of listeners) fn();
}

export const announceListPaused = () => set(true);
export const clearListPause = () => set(false);

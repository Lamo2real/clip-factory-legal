// Upload on Review waits 8 seconds behind an Undo toast before it is sent (§82 U1 to U5). Like throwAways.ts, this store
// outlives the Review screen: the toast lives on above every page, so leaving Review inside the 8 seconds still uploads
// the clip once the time is up, and Undo brings the card back on whichever Review is on screen by then. Closing the page
// sends it at once (the toast host commits every Undo on `pagehide`, and Upload's request goes with keepalive), so a
// clip is never lost and never sent twice. Auto-posting never waits on this: it is the owner's own tap only.
import { useSyncExternalStore } from "react";
import { api } from "../api/index.ts";
import type { Clip } from "../api/types.ts";
import type { Toaster } from "../components/Toasts.tsx";

/** How long Upload's Undo stays (the app's one Undo time). */
export const UPLOAD_UNDO_MS = 8000;
/** The Undo toast's words while the clip waits to go up. */
export const UPLOAD_WAITING = "Uploading your clip.";

/**
 * The Undo window. The mock API (tests and `npm run dev:mock`) sends at once unless a test sets
 * `window.__cfMockFaults.uploadUndoMs`, so a flow that only needs an upload does not wait 8 s.
 */
export function uploadUndoMs(): number {
  if (typeof window === "undefined") return UPLOAD_UNDO_MS;
  const faults = (window as unknown as { __cfMockFaults?: { uploadUndoMs?: number } }).__cfMockFaults;
  if (!faults) return UPLOAD_UNDO_MS;
  return typeof faults.uploadUndoMs === "number" ? faults.uploadUndoMs : 0;
}

const hidden = new Set<string>();
const listeners = new Set<() => void>();
const backListeners = new Set<(clipId: string) => void>();
let snapshot: ReadonlySet<string> = new Set();

function changed() {
  snapshot = new Set(hidden);
  for (const fn of listeners) fn();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** The clip ids to leave out of Review right now: their Upload is waiting out its Undo, or was sent. */
export function useUploadsWaiting(): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => snapshot,
  );
}

/** Whether this clip's Upload is waiting out its Undo (or was sent). */
export function isUploadWaiting(clipId: string): boolean {
  return hidden.has(clipId);
}

/** Calls `fn` with the clip id each time a card comes back: Undo, or the Upload did not go through. */
export function onUploadBack(fn: (clipId: string) => void): () => void {
  backListeners.add(fn);
  return () => {
    backListeners.delete(fn);
  };
}

/** The card shows again (Undo, or the Upload failed after its wait). */
export function uploadBack(clipId: string): void {
  if (!hidden.delete(clipId)) return;
  changed();
  for (const fn of backListeners) fn(clipId);
}

/** Lets auto-posting take the clip again (an Upload that did not go through after its wait). Never fails. */
export function letGo(clipId: string): void {
  void quietly(() => api().unholdClip(clipId));
}

/** An api call that never throws out of here. */
function quietly(call: () => Promise<unknown>): Promise<void> {
  try {
    return call().then(
      () => undefined,
      () => undefined,
    );
  } catch {
    return Promise.resolve();
  }
}

/**
 * Upload's wait. `hideAfter` ms after the tap (the card's leaving motion) the card leaves Review, and "Uploading your
 * clip." shows with Undo for 8 s. Resolves `true` when the time is up (or the page is closing): send it now. Resolves
 * `false` on Undo: the card is back and nothing was sent. With no wait (the mock API), resolves `true` at once and
 * nothing is hidden or shown.
 *
 * The tap also holds the clip on the server (POST /hold, as Throw away does, §46.13), so no auto-posting run sends it
 * during the wait; Undo lets it go again (after the hold's own answer). Upload itself ignores the hold.
 */
export function waitToUpload(clip: Clip, toast: Toaster, hideAfter = 0): Promise<boolean> {
  const ms = uploadUndoMs();
  if (ms <= 0) return Promise.resolve(true);
  const { clipId } = clip;
  const held = quietly(() => api().holdClip(clipId));
  const hide = setTimeout(() => {
    hidden.add(clipId);
    changed();
  }, hideAfter);
  return new Promise<boolean>((resolve) => {
    toast.undo(UPLOAD_WAITING, {
      ms,
      icon: "upload",
      onUndo: () => {
        clearTimeout(hide);
        uploadBack(clipId);
        void held.then(() => quietly(() => api().unholdClip(clipId)));
        resolve(false);
      },
      onCommit: () => {
        clearTimeout(hide);
        if (!hidden.has(clipId)) {
          hidden.add(clipId);
          changed();
        }
        resolve(true);
      },
    });
  });
}

/** Tests only: forget every waiting upload. */
export function resetUploadsWaiting(): void {
  hidden.clear();
  changed();
}

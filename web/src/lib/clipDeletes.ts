// Clips the owner deleted (DELETE /v1/clips/{clipId}, owner request 2026-11-29: "Nothing should not be deletable.").
// Like a job delete, nothing is sent while the 5-second Undo is up; the clip stays out of the Library (and every list
// that asks) from the tap on, so a reload or a live event answered a moment before can never show it again.
import { say } from "./helperComputer.ts";
import { useSyncExternalStore } from "react";
import { api } from "../api/index.ts";
import { ApiError, friendlyMessage } from "../api/errors.ts";
import type { Clip, Platform, Post } from "../api/types.ts";
import type { Toaster } from "../components/Toasts.tsx";
import { byPlatformOrder, PLATFORM_LABEL } from "./format.ts";

/** How long Undo stays up for a clip delete. */
export const CLIP_UNDO_MS = 5000;

const hidden = new Set<string>();
const listeners = new Set<() => void>();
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

/** The clips deleted on this device (Undo still up, being sent, or done): leave them out. */
export function useDeletedClips(): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => snapshot,
  );
}

const backListeners = new Set<(clipIds: string[]) => void>();

/** Calls `fn` with the clip ids that came back (Undo, or the delete failed), so a list can step them back in. */
export function onClipsBack(fn: (clipIds: string[]) => void): () => void {
  backListeners.add(fn);
  return () => {
    backListeners.delete(fn);
  };
}

export function isClipDeleted(clipId: string): boolean {
  return hidden.has(clipId);
}

/** The places the clip is out on (a post that went up), in the app-wide platform order. */
export function postedOn(posts: readonly Pick<Post, "platform" | "status">[]): Platform[] {
  return [...new Set(byPlatformOrder(posts.filter((p) => p.status === "posted")).map((p) => p.platform))];
}

/** "TikTok", "TikTok and YouTube", "YouTube, TikTok and X". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The kid-proof sentence while the clip is being posted (the server says the same with a 409), else null. */
export function busyReason(clip: Pick<Clip, "status">, posts: readonly Pick<Post, "status" | "mac">[]): string | null {
  if (posts.some((p) => p.status === "mac" && p.mac?.state === "working")) {
    return say("Your Mac is posting this clip right now. Wait until it's done, then try again.");
  }
  if (clip.status === "publishing" || posts.some((p) => p.status === "queued")) {
    return "This clip is being posted right now. Wait a minute, then try again.";
  }
  return null;
}

/** What the confirm sheet says: the clip by name, that it can't be got back, and where it stays posted. */
export function deleteClipCopy(
  clip: Pick<Clip, "hook">,
  posts: readonly Pick<Post, "platform" | "status">[],
): { title: string; body: string; posted: string | null } {
  const hook = clip.hook.trim() || "this clip";
  const name = hook.length > 60 ? `${hook.slice(0, 57).trimEnd()}…` : hook;
  const on = postedOn(posts).map((p) => PLATFORM_LABEL[p]);
  return {
    title: `Delete “${name}”?`,
    body: "You can't get it back.",
    posted: on.length ? `This only removes it from the app. It stays on ${joinNames(on)}.` : null,
  };
}

export interface ClipDeleteHooks {
  /** Undo was tapped in time: nothing was sent. */
  onUndo?: () => void;
  /** The delete failed: the clip is back. */
  onFail?: () => void;
}

/** Hides the clip at once and shows "Clip deleted." with Undo for 5 seconds; the delete is sent when the toast ends. */
export function deleteClipWithUndo(clipId: string, toast: Toaster, hooks: ClipDeleteHooks = {}): void {
  if (hidden.has(clipId)) return;
  hidden.add(clipId);
  changed();
  const back = () => {
    hidden.delete(clipId);
    changed();
    for (const fn of backListeners) fn([clipId]);
  };
  toast.undo("Clip deleted.", {
    ms: CLIP_UNDO_MS,
    onUndo: () => {
      back();
      hooks.onUndo?.();
    },
    onCommit: () => {
      void api()
        .deleteClip(clipId)
        .catch((e: unknown) => {
          if (e instanceof ApiError && e.status === 404) return; // gone already (another device): it stays gone
          back();
          toast.error(friendlyMessage(e));
          hooks.onFail?.();
        });
    },
  });
}

// Clips Funded › Production: delete videos (docs/CONTRACTS.md §62). Every video on the list has its own Delete
// (a trash icon and the word), and "Pick several" ticks many to delete together. A sheet names the video(s) and says
// what goes; a posted one says it only leaves the app (never unposted). A video nothing is making leaves the list at
// once with a "Deleted" toast and Undo for 5 s; the real DELETE runs when Undo is gone. A video still being made is
// deleted at once (the API stops its run first, so it spends nothing more), so its toast has no Undo.
import "../styles/sd-delete.css";
import { useState } from "react";
import { useToast } from "../../components/Toasts.tsx";
import { storiesApi } from "../api/client.ts";
import type { Story } from "../api/types.ts";
import { SIcon } from "../settings/bits.tsx";
import { StSheet } from "./kit.tsx";
import { PLATFORM_LABEL, say } from "./words.ts";
import { settleAtMost } from "./pool.ts";

/** How long Undo stays on a deleted video's toast. */
export const VIDEO_UNDO_MS = 5000;

export const VIDEO_DELETE_WORDS = {
  remove: "Delete",
  keep: "Keep it",
  pick: "Pick several",
  done: "Done",
  picked: (n: number) => (n === 1 ? "1 picked" : `${n} picked`),
  deleteN: (n: number) => (n === 1 ? "Delete 1" : `Delete ${n}`),
  failed: "That video could not be deleted. Try again.",
  failedN: (n: number) => (n === 1 ? "1 video could not be deleted. Try again." : `${n} videos could not be deleted. Try again.`),
};

type DeletableStory = Pick<Story, "storyId" | "title" | "status" | "currentJobId" | "posted">;

/** A video a run is on (queued or running): deleting it stops that run first. */
export function beingMade(s: Pick<Story, "status" | "currentJobId">): boolean {
  return s.status === "producing" || (s.status === "draft" && !!s.currentJobId);
}

/** The sheet's words for these videos: its title and the lines under it (what goes, a stop, where posts stay). */
export function deleteWords(stories: DeletableStory[]): { title: string; lines: string[]; toast: string } {
  const one = stories.length === 1 ? stories[0]! : null;
  const title = one ? `Delete “${one.title}”?` : `Delete ${stories.length} videos?`;
  const lines = [one ? "Its video, pictures and steps are deleted. You can't get them back." : "Their videos, pictures and steps are deleted. You can't get them back."];
  const making = stories.filter(beingMade).length;
  if (making) lines.push(one ? "It stops being made first." : making === stories.length ? "They stop being made first." : `${making} being made ${making === 1 ? "stops" : "stop"} first.`);
  const where = [...new Set(stories.flatMap((s) => (s.posted ?? []).map((p) => PLATFORM_LABEL[p.platform] ?? p.platform)))];
  if (where.length) lines.push(`This only removes it from the app. It stays on ${listOf(where)}.`);
  return { title, lines, toast: one ? `Deleted “${one.title}”.` : `Deleted ${stories.length} videos.` };
}

function listOf(names: string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** How many deletes run at once. */
const DELETES_AT_ONCE = 4;

/**
 * Deleting videos from a list: `ask` opens the sheet for one or many, `hidden` are the ones gone from the list (Undo
 * brings them back), `sheet` is the sheet to draw. `onGone` runs once the API answered (the list reads again). With
 * `undo` false (a video's own page, which is left at once) the delete runs at once.
 */
export function useDeleteVideos(ws: string, onGone: (allDeleted: boolean) => void, { undo = true }: { undo?: boolean } = {}) {
  const toast = useToast();
  const [asking, setAsking] = useState<DeletableStory[] | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());

  const hide = (ids: string[], on: boolean) =>
    setHidden((h) => {
      const n = new Set(h);
      for (const id of ids) {
        if (on) n.add(id);
        else n.delete(id);
      }
      return n;
    });

  async function deleteAll(list: DeletableStory[]): Promise<DeletableStory[]> {
    const results = await settleAtMost(list, DELETES_AT_ONCE, (s) => storiesApi().deleteStory(ws, s.storyId));
    return list.filter((_, i) => results[i]!.status === "rejected" && !isGone(results[i] as PromiseRejectedResult));
  }

  function finish(list: DeletableStory[], failed: DeletableStory[], err?: unknown) {
    if (failed.length) {
      hide(
        failed.map((s) => s.storyId),
        false,
      );
      toast.error(failed.length === 1 && list.length === 1 ? say(err, VIDEO_DELETE_WORDS.failed) : VIDEO_DELETE_WORDS.failedN(failed.length));
    }
    onGone(!failed.length);
  }

  function confirm() {
    const list = asking ?? [];
    setAsking(null);
    if (!list.length) return;
    const words = deleteWords(list);
    const ids = list.map((s) => s.storyId);
    hide(ids, true);
    const run = () =>
      deleteAll(list).then(
        (failed) => finish(list, failed),
        (e) => finish(list, list, e),
      );
    if (!undo || list.some(beingMade)) {
      // a run is on: stop it now, so it spends nothing more while an Undo waits
      void run();
      toast.info(words.toast);
      return;
    }
    toast.undo(words.toast, { ms: VIDEO_UNDO_MS, onUndo: () => hide(ids, false), onCommit: () => void run() });
  }

  const sheet = asking ? <ConfirmDeleteVideos stories={asking} onKeep={() => setAsking(null)} onDelete={confirm} /> : null;
  function ask(s: DeletableStory[]) {
    if (s.length) setAsking(s);
  }
  return { ask, hidden, sheet };
}

/** A 404 means it is gone already: that counts as deleted. */
function isGone(r: PromiseRejectedResult): boolean {
  const e = r.reason as { status?: number } | null;
  return !!e && e.status === 404;
}

/** "Delete “X”?": what goes, "Keep it" and "Delete". */
export function ConfirmDeleteVideos({ stories, onKeep, onDelete }: { stories: DeletableStory[]; onKeep: () => void; onDelete: () => void }) {
  const w = deleteWords(stories);
  return (
    <StSheet
      title={w.title}
      onClose={onKeep}
      className="st-vdel-sheet"
      actions={
        <>
          <button data-press="" type="button" className="st-btn" onClick={onKeep}>
            {VIDEO_DELETE_WORDS.keep}
          </button>
          <button data-press="strong" type="button" className="st-btn st-btn--main" onClick={onDelete}>
            <SIcon name="trash" size={20} />
            {VIDEO_DELETE_WORDS.remove}
          </button>
        </>
      }
    >
      {stories.length > 1 ? (
        <ul className="st-vdel-names">
          {stories.slice(0, 6).map((s) => (
            <li key={s.storyId}>{s.title}</li>
          ))}
          {stories.length > 6 ? <li>and {stories.length - 6} more</li> : null}
        </ul>
      ) : null}
      {w.lines.map((l) => (
        <p key={l} className="st-vdel-line">
          {l}
        </p>
      ))}
    </StSheet>
  );
}

/** One video's Delete on its card: the trash and the word. */
export function DeleteVideoButton({ title, onDelete }: { title: string; onDelete: () => void }) {
  return (
    <button data-press="" type="button" className="st-btn" aria-label={`${VIDEO_DELETE_WORDS.remove} ${title}`} onClick={onDelete}>
      <SIcon name="trash" size={20} />
      {VIDEO_DELETE_WORDS.remove}
    </button>
  );
}

/** The bar while several are being picked: how many, Delete N, Done. Glass, floating at the bottom. */
export function PickBar({ count, onDelete, onDone }: { count: number; onDelete: () => void; onDone: () => void }) {
  return (
    <div className="st-vdel-bar st-glass st-glass--float lift-in" role="region" aria-label="Picked videos">
      <span className="st-vdel-bar__n" aria-live="polite">
        {VIDEO_DELETE_WORDS.picked(count)}
      </span>
      <button data-press="strong" type="button" className="st-btn st-btn--main" aria-disabled={count === 0 || undefined} onClick={() => count && onDelete()}>
        <SIcon name="trash" size={20} />
        {VIDEO_DELETE_WORDS.deleteN(count)}
      </button>
      <button data-press="" type="button" className="st-btn" onClick={onDone}>
        {VIDEO_DELETE_WORDS.done}
      </button>
    </div>
  );
}

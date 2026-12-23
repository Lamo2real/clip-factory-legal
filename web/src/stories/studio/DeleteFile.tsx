// Clips Funded › Library: delete one file (the owner, 29 Nov: "Nothing should not be deletable"). A file the video or
// character still needs (`inUse`: the current video, storyboard, scene pictures and clips, a character's own picture)
// has no Delete: the whole video goes in Production instead. Every other file has its own Delete (a trash icon and the
// word); a sheet asks "Delete “X”?", the file leaves the list at once with a "Deleted" toast and Undo for 5 s, and the
// real DELETE runs when Undo is gone. The look is the one of DeleteVideos.tsx.
import "../styles/sd-delete.css";
import { useState } from "react";
import { useToast } from "../../components/Toasts.tsx";
import { storiesApi } from "../api/client.ts";
import type { LibraryItem } from "../api/types.ts";
import { SIcon } from "../settings/bits.tsx";
import { StSheet } from "./kit.tsx";
import { say } from "./words.ts";

/** How long Undo stays on a deleted file's toast. */
export const FILE_UNDO_MS = 5000;

export const FILE_DELETE_WORDS = {
  remove: "Delete",
  keep: "Keep it",
  gone: "You can't get it back.",
  failed: "That file could not be deleted. Try again.",
};

/** The file as the sheet names it: its kind ("Sound mix") and what it belongs to. */
export interface DeletableFile {
  assetId: string;
  /** what kind of file, in words ("Sound mix") */
  what: string;
  /** the video or character it belongs to */
  title: string;
}

/** Whether the Library offers Delete for this file (an API that does not say `inUse` yet offers it: it checks again). */
export function canDelete(item: Pick<LibraryItem, "inUse" | "kind">): boolean {
  return !item.inUse && item.kind !== "design_ref";
}

export function fileDeleteWords(f: DeletableFile): { title: string; line: string; toast: string } {
  const from = f.title ? `From “${f.title}”. ` : "";
  return { title: `Delete “${f.what}”?`, line: `${from}Only this file goes. ${FILE_DELETE_WORDS.gone}`, toast: `Deleted the ${f.what.toLowerCase()}.` };
}

/**
 * Deleting Library files: `ask` opens the sheet for one, `hidden` are the ones gone from the list (Undo brings them
 * back; one the API refused comes back with its reason), `sheet` is the sheet to draw.
 */
export function useDeleteFile(ws: string) {
  const toast = useToast();
  const [asking, setAsking] = useState<DeletableFile | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());

  const hide = (id: string, on: boolean) =>
    setHidden((h) => {
      const n = new Set(h);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  async function run(f: DeletableFile) {
    try {
      await storiesApi().deleteLibraryFile(ws, f.assetId);
    } catch (e) {
      if ((e as { status?: number } | null)?.status === 404) return; // gone already: that counts as deleted
      hide(f.assetId, false);
      toast.error(say(e, FILE_DELETE_WORDS.failed));
    }
  }

  function confirm() {
    const f = asking;
    setAsking(null);
    if (!f) return;
    hide(f.assetId, true);
    toast.undo(fileDeleteWords(f).toast, { ms: FILE_UNDO_MS, onUndo: () => hide(f.assetId, false), onCommit: () => void run(f) });
  }

  const sheet = asking ? <ConfirmDeleteFile file={asking} onKeep={() => setAsking(null)} onDelete={confirm} /> : null;
  return { ask: setAsking, hidden, sheet };
}

/** "Delete “X”?": only this file goes, "Keep it" and "Delete". */
export function ConfirmDeleteFile({ file, onKeep, onDelete }: { file: DeletableFile; onKeep: () => void; onDelete: () => void }) {
  const w = fileDeleteWords(file);
  return (
    <StSheet
      title={w.title}
      onClose={onKeep}
      className="st-vdel-sheet"
      actions={
        <>
          <button data-press="" type="button" className="st-btn" onClick={onKeep}>
            {FILE_DELETE_WORDS.keep}
          </button>
          <button data-press="strong" type="button" className="st-btn st-btn--main" onClick={onDelete}>
            <SIcon name="trash" size={20} />
            {FILE_DELETE_WORDS.remove}
          </button>
        </>
      }
    >
      <p className="st-vdel-line">{w.line}</p>
    </StSheet>
  );
}

/** One file's Delete on its row: the trash and the word. */
export function DeleteFileButton({ label, onDelete }: { label: string; onDelete: () => void }) {
  return (
    <button data-press="" type="button" className="st-btn st-file__delete" aria-label={`${FILE_DELETE_WORDS.remove} ${label}`} onClick={onDelete}>
      <SIcon name="trash" size={20} />
      {FILE_DELETE_WORDS.remove}
    </button>
  );
}

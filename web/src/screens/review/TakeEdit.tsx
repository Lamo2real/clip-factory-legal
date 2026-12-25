// Your take, edited in Review (docs/CONTRACTS.md §94 T1 to T6): the card's quiet "Your take" line gets a small Edit
// button when the owner can put their own words in its place (the clip knows where its take is drawn, and no voice says
// it). Edit opens one short field with Save and Cancel; Save sends the words, and the clip is drawn again with them, like
// a campaign edit (the card's CR switch asks the clip again while it is made and says when it is ready). A take a voice
// says, or a clip made before this, keeps the plain read-only line.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { api } from "../../api/index.ts";
import { friendlyMessage } from "../../api/errors.ts";
import type { Clip } from "../../api/types.ts";
import { Icon } from "../../components/Icon.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { Button } from "../../components/ui.tsx";
import { TAKE_MAX, takeEditable, takeProblem, tidyTake } from "../../lib/take.ts";
import { YourTake } from "./Review.tsx";

/** The words of the take as the clip shows them now: the owner's own, or the ones it was made with. */
export const takeNow = (c: Pick<Clip, "take" | "takeEdit">) => c.takeEdit ?? c.take;

export const TAKE_WORDS_UI = {
  edit: "Edit",
  editLabel: "Edit your take",
  save: "Save",
  cancel: "Cancel",
  drawing: "Drawing it…",
} as const;

export function TakeEdit({ clip, onClip, locked = false }: { clip: Clip; onClip: (c: Clip) => void; locked?: boolean }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState("");
  const [why, setWhy] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // New words were saved: the line gets one soft highlight.
  const [saved, setSaved] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const now = takeNow(clip);
  const drawing = clip.overlay?.status === "working" && !!clip.overlay.take;
  const failed = clip.overlay?.status === "failed" && !!clip.overlay.take;

  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);

  if (!now) return null;
  if (!takeEditable(clip)) return <YourTake text={now} />;

  function start() {
    setSaved(false);
    setWords(now ?? "");
    setWhy(null);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setWhy(null);
    requestAnimationFrame(() => editButton.current?.focus());
  }

  async function save() {
    const problem = takeProblem(words);
    if (problem) {
      setWhy(problem);
      field.current?.focus();
      return false;
    }
    if (tidyTake(words) === now) {
      close();
      return true;
    }
    setSaving(true);
    try {
      onClip(await api().editTake(clip.clipId, tidyTake(words)));
      setSaved(true);
      close();
      return true;
    } catch (e) {
      setWhy(friendlyMessage(e));
      toast.error(friendlyMessage(e));
      return false;
    } finally {
      setSaving(false);
    }
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      void save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  }

  if (open) {
    return (
      <div className="review-card__take take-edit" data-help="your-take-edit">
        <label className="review-card__take-label" htmlFor={`${id}-take`}>
          Your take
        </label>
        <input
          ref={field}
          id={`${id}-take`}
          className="input take-edit__field"
          value={words}
          maxLength={TAKE_MAX}
          enterKeyHint="done"
          aria-invalid={why ? true : undefined}
          aria-describedby={why ? `${id}-why` : undefined}
          onChange={(e) => {
            setWords(e.target.value);
            if (why) setWhy(null);
          }}
          onKeyDown={onKey}
        />
        {why ? (
          <p className="take-edit__why" id={`${id}-why`} role="alert">
            <Icon name="alert" size={16} />
            {why}
          </p>
        ) : null}
        <div className="take-edit__actions">
          <Button variant="glass" size="sm" icon="check" act="keep" loading={saving} onClick={save}>
            {TAKE_WORDS_UI.save}
          </Button>
          <Button variant="ghost" size="sm" onClick={close} disabled={saving}>
            {TAKE_WORDS_UI.cancel}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={`review-card__take take-edit is-shut${saved ? " is-saved" : ""}`} data-help="your-take-line">
      <p className="take-edit__line">
        <span className="review-card__take-label">Your take</span> <span className="user-text">{now}</span>
      </p>
      {drawing ? (
        <span className="take-edit__state" role="status">
          <span className="spinner" aria-hidden="true" />
          {TAKE_WORDS_UI.drawing}
        </span>
      ) : (
        <Button
          ref={editButton}
          variant="ghost"
          size="sm"
          icon="edit"
          aria-label={TAKE_WORDS_UI.editLabel}
          disabled={locked}
          onClick={start}
        >
          {TAKE_WORDS_UI.edit}
        </Button>
      )}
      {failed ? (
        <p className="take-edit__why" role="alert">
          <Icon name="alert" size={16} />
          {clip.overlay?.error}
        </p>
      ) : null}
    </div>
  );
}

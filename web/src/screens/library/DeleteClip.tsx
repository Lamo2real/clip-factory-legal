import { useRef, useState } from "react";
import type { Clip, Post } from "../../api/types.ts";
import { Sheet } from "../../components/Sheet.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { Button } from "../../components/ui.tsx";
import { busyReason, deleteClipCopy, deleteClipWithUndo, type ClipDeleteHooks } from "../../lib/clipDeletes.ts";
import { crumble } from "../jobs/jobMotion.ts";

/**
 * Delete on a kept clip (the Library card and the clip's page): one tap asks first, naming the clip, saying it can't
 * be got back and, when it is posted, that it stays on those apps. Then "Clip deleted." with Undo for 5 seconds.
 * In a list (an ancestor marked data-rise, the Library's grid) the card crumbles where it was as it goes (§78 L2).
 */
export function DeleteClipButton({
  clip,
  posts,
  size = "sm",
  className,
  onDeleted,
  ...hooks
}: {
  clip: Clip;
  /** The clip's posts (what it is posted on, and whether one is being sent right now). */
  posts: readonly Pick<Post, "platform" | "status" | "mac">[];
  size?: "sm" | "md" | "lg";
  className?: string;
  /** Runs once the owner said Delete (the Undo toast is up). */
  onDeleted?: () => void;
} & ClipDeleteHooks) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const copy = deleteClipCopy(clip, posts);
  function press() {
    const busy = busyReason(clip, posts);
    if (busy) toast.info(busy, { group: "clip-delete" });
    else setAsking(true);
  }
  function remove() {
    setAsking(false);
    crumble([button.current?.closest<HTMLElement>("[data-rise]") ?? null]);
    deleteClipWithUndo(clip.clipId, toast, hooks);
    onDeleted?.();
  }
  return (
    <>
      <Button ref={button} variant="ghost" size={size} icon="trash" onClick={press} className={className}>
        Delete
      </Button>
      {asking ? (
        <Sheet
          title={copy.title}
          onClose={() => setAsking(false)}
          actions={
            <>
              <Button icon="x" onClick={() => setAsking(false)}>
                Keep it
              </Button>
              <Button variant="danger" icon="trash" act="delete" onClick={remove}>
                Delete
              </Button>
            </>
          }
        >
          <p>{copy.body}</p>
          {copy.posted ? <p>{copy.posted}</p> : null}
        </Sheet>
      ) : null}
    </>
  );
}

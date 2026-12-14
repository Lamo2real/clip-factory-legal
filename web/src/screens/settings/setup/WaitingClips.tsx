// Post the waiting clips (docs/CONTRACTS.md §17.6, P2-1): on a connected platform's When it's done card, the clips
// kept before it was connected that still wait for it. One tap is the owner's Upload for them: they go up newest
// first with the clip flow's normal steps. Shown only while something waits; it never touches auto-posting.
import { useCallback, useEffect, useState } from "react";
import { api } from "../../../api/index.ts";
import { friendlyMessage } from "../../../api/errors.ts";
import type { Platform, WaitingClips as Waiting } from "../../../api/types.ts";
import { Icon } from "../../../components/Icon.tsx";
import { useToast } from "../../../components/Toasts.tsx";
import { Button } from "../../../components/ui.tsx";
import { sounds } from "../../../lib/sounds.ts";
import { burstAfterTick } from "./bits.tsx";

export const POST_WAITING = "Post the waiting clips";

/** "1 clip waiting", "3 clips waiting". */
export function waitingLine(n: number): string {
  return `${n} ${n === 1 ? "clip" : "clips"} waiting`;
}

/** What the toast says after the tap: how many started, and whether some still wait (time ran out). */
export function sentLine(name: string, sent: number, left: number): string {
  const going = sent === 0 ? "Nothing new to post." : `Posting ${sent} ${sent === 1 ? "clip" : "clips"} on ${name}.`;
  return left > 0 ? `${going} Tap again for the other ${left}.` : going;
}

export function WaitingClips({ platform, name }: { platform: Platform; name: string }) {
  const toast = useToast();
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setWaiting(await api().waitingClips(platform));
    } catch {
      setWaiting(null); // a failed count shows nothing: Try again on each clip still works
    }
  }, [platform]);

  useEffect(() => {
    void load();
  }, [load]);

  /** The owner's tap; false when nothing went (the error toast says why and the button plays its failure). */
  async function post(): Promise<boolean> {
    if (!waiting?.account) return false;
    setBusy(true);
    try {
      const out = await api().postWaitingClips(platform, waiting.account);
      if (out.sent > 0) {
        burstAfterTick(undefined, 120, 0, "pixel");
        sounds.play("success");
        toast.success(sentLine(name, out.sent, out.left));
      } else toast.info(sentLine(name, out.sent, out.left));
      return out.sent > 0;
    } catch (e) {
      toast.error(friendlyMessage(e));
      return false;
    } finally {
      setBusy(false);
      void load();
    }
  }

  if (!waiting?.account || waiting.clips < 1) return null;
  return (
    <div className="done-panel__actions" data-setup="waiting">
      <p className="gstep__note" role="status">
        <Icon name="clock" size={18} />
        {waitingLine(waiting.clips)}
      </p>
      <Button variant="primary" icon="upload" act="upload" loading={busy} onClick={() => post()}>
        {POST_WAITING}
      </Button>
    </div>
  );
}

// The page the unsubscribe link in every email opens (docs/CONTRACTS.md §112). No sign-in, no email on screen. One big
// button; after it, "You're unsubscribed" and one way back ("Join the list again", which opens the app and its own
// statement). An old link gets a kind page, and the owner's own test link says it was only a test.
import { useEffect, useId, useState } from "react";
import "../../styles/signup.css";
import { api } from "../../api/index.ts";
import type { UnsubInfo } from "../../api/types.ts";
import { ClipMark } from "../../components/ClipMark.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Button, Swash } from "../../components/ui.tsx";
import { useAction } from "../../lib/motion.ts";

type View = "loading" | "ask" | "done" | "old" | "failed";

export function Unsubscribe({ token, onOpenApp }: { token: string; onOpenApp: () => void }) {
  const [view, setView] = useState<View>("loading");
  const [info, setInfo] = useState<UnsubInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const stop = useAction("send");

  useEffect(() => {
    let live = true;
    api()
      .getUnsub(token)
      .then((i) => {
        if (!live) return;
        setInfo(i);
        setView(!i.valid ? "old" : i.state === "unsubscribed" ? "done" : "ask");
      })
      .catch(() => live && setView("failed"));
    return () => {
      live = false;
    };
  }, [token]);

  async function unsubscribe() {
    if (busy) return;
    setBusy(true);
    try {
      await api().unsubscribe(token);
      setView("done");
    } catch {
      stop.fail();
      setView("failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="signin" id="main">
      <section className="signin__card glass glass--lead" aria-labelledby={`${id}-t`} data-view={view}>
        <div className="brand brand--large" aria-hidden="true">
          <ClipMark />
          <span className="brand__name">
            Clip <em>Factory</em>
          </span>
        </div>
        {view === "loading" ? (
          <p className="signin__lede" role="status">
            One moment…
          </p>
        ) : view === "ask" ? (
          <div className="signup-calm">
            <h1 className="signin__title" id={`${id}-t`}>
              Stop Clip Factory <Swash>emails</Swash>?
            </h1>
            <p className="signin__lede">
              Emails are how Clip Factory is paid for, so the app will pause for you. Your clips and settings stay.
            </p>
            {info?.test ? <p className="field__hint">This is the owner's test link. Nothing will change.</p> : null}
            <Button variant="primary" size="lg" block loading={busy} act={stop} onClick={() => void unsubscribe()}>
              Unsubscribe
            </Button>
          </div>
        ) : view === "done" ? (
          <div className="signup-calm" role="status">
            <Icon name="checkCircle" size={34} />
            <h1 className="signin__title" id={`${id}-t`}>
              {info?.test ? (
                <>
                  That was only a <Swash>test</Swash>.
                </>
              ) : (
                <>
                  All <Swash>done</Swash>.
                </>
              )}
            </h1>
            <p className="signin__lede">
              {info?.test
                ? "The owner's test link works. Nobody was unsubscribed."
                : "You're unsubscribed. Clip Factory is paused for you, and your clips are kept."}
            </p>
            {info?.test ? null : (
              <Button variant="glass" block onClick={onOpenApp}>
                Join the list again
              </Button>
            )}
          </div>
        ) : view === "old" ? (
          <div className="signup-calm" role="status">
            <Icon name="clock" size={34} />
            <h1 className="signin__title" id={`${id}-t`}>
              This link is <Swash>old</Swash>.
            </h1>
            <p className="signin__lede">Open the newest email, or sign in to Clip Factory to change your emails.</p>
            <Button variant="glass" block onClick={onOpenApp}>
              Open Clip Factory
            </Button>
          </div>
        ) : (
          <div className="signup-calm" role="alert">
            <Icon name="alert" size={34} />
            <h1 className="signin__title" id={`${id}-t`}>
              That did not <Swash>work</Swash>.
            </h1>
            <p className="signin__lede">Check your connection and tap the link in the email again.</p>
            <Button variant="glass" block onClick={() => location.reload()}>
              Try again
            </Button>
          </div>
        )}
      </section>
    </main>
  );
}

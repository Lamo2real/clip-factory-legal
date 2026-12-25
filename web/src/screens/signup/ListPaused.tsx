// The kind screen for a person who left the owner's email list (docs/CONTRACTS.md §112). Clip Factory is paused for
// them, nothing of theirs is deleted, and one button, "Join the list again", puts the price back in their hands: the
// words sit right above it, and the tap records a new proof. A small Sign out is the only other way.
import { useId, useState } from "react";
import "../../styles/signup.css";
import { api } from "../../api/index.ts";
import { ApiError, friendlyMessage } from "../../api/errors.ts";
import { ClipMark } from "../../components/ClipMark.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Button, Swash } from "../../components/ui.tsx";
import { CONSENT_CHECKBOX, CONSENT_HASH, CONSENT_PARTS, CONSENT_VERSION } from "../../lib/consent.ts";
import { useAction } from "../../lib/motion.ts";
import { ConsentDetails, PriceCard } from "./SignUp.tsx";
import { PressLabel } from "../../lib/press.tsx";

export function ListPaused({ onJoined, onSignOut }: { onJoined: () => void; onSignOut: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const join = useAction("connect");

  async function rejoin() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api().joinList({ version: CONSENT_VERSION, textHash: CONSENT_HASH });
      onJoined();
    } catch (e) {
      join.fail();
      setError(e instanceof ApiError ? friendlyMessage(e) : "That did not work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="signin" id="main">
      <section className="signin__card glass glass--lead" aria-labelledby={`${id}-t`} data-view="list-paused">
        <div className="brand brand--large" aria-hidden="true">
          <ClipMark />
          <span className="brand__name">
            Clip <em>Factory</em>
          </span>
        </div>
        <div className="signup-calm" role="status">
          <Icon name="heart" size={34} />
          <h1 className="signin__title" id={`${id}-t`}>
            We'll <Swash>miss</Swash> you.
          </h1>
          <p className="signin__lede">
            You left the email list, so Clip Factory is paused for you. Your clips and settings are safe.
          </p>
          <PriceCard />
          <ConsentDetails />
          {error ? (
            <p className="form-error" role="alert">
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </p>
          ) : null}
          <p className="field__hint" data-testid="paused-terms">
            {`Tapping the button below means: "${CONSENT_CHECKBOX}". ${CONSENT_PARTS.terms}`}
          </p>
          <Button variant="primary" size="lg" block loading={busy} icon="heart" act={join} onClick={() => void rejoin()}>
            <PressLabel state={busy ? "busy" : "idle"} busy="Joining…">Join the list again</PressLabel>
          </Button>
          <Button variant="ghost" onClick={onSignOut} disabled={busy}>
            Sign out
          </Button>
        </div>
      </section>
    </main>
  );
}

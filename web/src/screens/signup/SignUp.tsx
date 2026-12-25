// Self sign-up (docs/CONTRACTS.md §112). "Clip Factory is free. The price: you get my emails." A required box, never
// ticked for the person, and the Sign up button stays off until it is ticked. Then the 6-digit code from the email, a
// celebration, and straight into the app. Every word of the price and the box is in lib/consent.ts: the same words are
// sent along, stored as proof and checked by the server, so what was on screen is what is proven.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import "../../styles/users.css";
import "../../styles/signup.css";
import { api } from "../../api/index.ts";
import { Icon } from "../../components/Icon.tsx";
import { DoneTick } from "../../components/DoneTick.tsx";
import { Button, Swash } from "../../components/ui.tsx";
import { auth, codeProblem, passwordProblem, signUpProblem, signUpRefusal } from "../../lib/auth.ts";
import { celebrate } from "../../lib/celebrate.ts";
import { CONSENT_CHECKBOX, CONSENT_DETAILS, CONSENT_PARTS, consentProof } from "../../lib/consent.ts";
import { useAction } from "../../lib/motion.ts";
import { passwordChecks } from "../../lib/welcomeLink.ts";
import { PasswordInput } from "../PasswordInput.tsx";
import { PressLabel } from "../../lib/press.tsx";

export type SignUpStep = "form" | "code" | "done";

/** How long the celebration shows before the app opens by itself (the button opens it at once). */
export const SIGNUP_DONE_MS = 2200;
/** How long "Send a new code" waits between two sends (Cognito's own sender allows few a day). */
export const RESEND_WAIT_S = 30;

/** The price, in the owner's words. The two sentences are one string in lib/consent.ts. */
export function PriceCard() {
  const free = CONSENT_PARTS.headline;
  const cost = CONSENT_PARTS.price;
  return (
    <div className="signup-price glass" data-testid="signup-price">
      <p className="signup-price__free">{free}</p>
      <p className="signup-price__cost">{cost}</p>
    </div>
  );
}

/** The one folded section: what the emails are, how often, what unsubscribing does. Privacy is one tap away. */
export function ConsentDetails() {
  return (
    <details className="cr-fold signup-more">
      <summary className="cr-fold__q">
        <Icon name="info" size={18} />
        <span>More details</span>
        <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
      </summary>
      <div className="cr-fold__body">
        <ul className="signup-more__list">
          {CONSENT_DETAILS.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="signup-more__line">
          <a href="/privacy.html" target="_blank" rel="noopener noreferrer">
            Privacy
          </a>
          {" · "}
          <a href="/terms.html" target="_blank" rel="noopener noreferrer">
            Terms
          </a>
        </p>
      </div>
    </details>
  );
}

/** The kind card for a day that is full, or sign-up switched off. One way back. */
export function SignUpClosed({ why, onBack }: { why: "full" | "closed"; onBack: () => void }) {
  return (
    <div className="signup-calm" role="status" data-why={why}>
      <Icon name="clock" size={34} />
      <h1 className="signin__title">
        {why === "full" ? (
          <>
            Full <Swash>today</Swash>.
          </>
        ) : (
          <>
            On a <Swash>break</Swash>.
          </>
        )}
      </h1>
      <p className="signin__lede">
        {why === "full" ? "Sign-ups are full today. Try again tomorrow." : "Sign-ups are paused for now."}
      </p>
      <Button variant="glass" block onClick={onBack}>
        Back to sign in
      </Button>
    </div>
  );
}

export function SignUp({
  full,
  onStep,
  onDone,
  onBack,
}: {
  /** Today's cap is already used up (the status said so before the form drew). */
  full: boolean;
  onStep: (step: SignUpStep) => void;
  onDone: () => void;
  /** Back to Sign in, with the email to start from and a line to say. */
  onBack: (email?: string, note?: string) => void;
}) {
  const [step, setStep] = useState<SignUpStep>("form");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ticked, setTicked] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<"full" | "closed" | null>(full ? "full" : null);
  const [wait, setWait] = useState(0);
  const [sent, setSent] = useState(false);
  const id = useId();
  const go = useAction("connect");
  const tick = useAction("tick");
  const doneAt = useRef<HTMLDivElement>(null);
  const checks = passwordChecks(password);

  const move = (next: SignUpStep) => {
    setStep(next);
    onStep(next);
  };

  // The resend button counts down.
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  // The celebration, then the app opens by itself.
  useEffect(() => {
    if (step !== "done") return;
    celebrate(doneAt.current, { size: "big", tap: true });
    const t = setTimeout(onDone, SIGNUP_DONE_MS);
    return () => clearTimeout(t);
  }, [step, onDone]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!ticked) {
      setError("Tick the box to sign up.");
      go.fail();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError("That email does not look right. Check it.");
      go.fail();
      return;
    }
    const problem = passwordProblem(password);
    if (problem) {
      setError(problem);
      go.fail();
      return;
    }
    setBusy(true);
    try {
      await auth().signUp(email, password, consentProof());
      setCode("");
      setSent(true);
      setWait(RESEND_WAIT_S);
      move("code");
    } catch (err) {
      go.fail();
      const why = signUpRefusal(err);
      if (why === "full" || why === "closed") setRefused(why);
      else setError(signUpProblem(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (code.replace(/\s+/g, "").length < 6) {
      setError("Type the 6 numbers from the email.");
      go.fail();
      return;
    }
    setBusy(true);
    try {
      await auth().confirmSignUp(email, code);
    } catch (err) {
      go.fail();
      setError(codeProblem(err));
      setBusy(false);
      return;
    }
    // Confirmed. Sign in straight away with the password just chosen. Someone who came back with a code from an
    // earlier visit has no password here: they sign in the usual way.
    if (!password) {
      setBusy(false);
      onBack(email.trim(), "Your email is confirmed. Now sign in.");
      return;
    }
    try {
      await auth().signIn(email, password);
      // The profile is made by the server when the code is confirmed; this makes sure, and does nothing twice.
      await api()
        .joinSelf()
        .catch(() => undefined);
      move("done");
    } catch {
      onBack(email.trim(), "Your email is confirmed. Now sign in.");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (busy || wait > 0) return;
    setError(null);
    setBusy(true);
    try {
      await auth().resendCode(email);
      setSent(true);
      setWait(RESEND_WAIT_S);
    } catch (err) {
      setError(codeProblem(err));
    } finally {
      setBusy(false);
    }
  }

  if (refused) return <SignUpClosed why={refused} onBack={() => onBack()} />;

  if (step === "done") {
    return (
      <div className="signup-done" ref={doneAt}>
        <DoneTick size={72} />
        <h1 className="signin__title">
          You are <Swash>in</Swash>!
        </h1>
        <p className="signin__lede">Your Clip Factory is ready.</p>
        <Button variant="primary" size="lg" block iconAfter="chevronRight" onClick={onDone}>
          Open Clip Factory
        </Button>
      </div>
    );
  }

  if (step === "code") {
    return (
      <>
        <h1 className="signin__title">
          Check your <Swash>email</Swash>.
        </h1>
        <p className="signin__lede">
          {email ? (
            <>
              We sent 6 numbers to <strong className="user-text">{email.trim()}</strong>.
            </>
          ) : (
            "Type your email and the 6 numbers we sent."
          )}
        </p>
        <form className="signin__form" onSubmit={confirm} noValidate>
          {!email ? (
            <div className="field">
              <label className="field__label" htmlFor={`${id}-e2`}>
                Email
              </label>
              <input
                id={`${id}-e2`}
                className="input"
                type="email"
                autoComplete="username"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          ) : null}
          <div className="field">
            <label className="field__label" htmlFor={`${id}-c`}>
              The 6 numbers
            </label>
            <input
              id={`${id}-c`}
              className="input signup-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={12}
              placeholder="123456"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={!!error || undefined}
            />
          </div>
          {error ? (
            <p className="form-error" role="alert">
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </p>
          ) : sent ? (
            <p className="field__hint" role="status">
              {wait > 0 ? "A new code is on its way. Look in your spam too." : "Look in your spam too."}
            </p>
          ) : null}
          <Button type="submit" variant="primary" size="lg" block loading={busy} icon="check" act={go}>
            <PressLabel state={busy ? "busy" : "idle"} busy="Checking…">Confirm</PressLabel>
          </Button>
          <Button type="button" variant="ghost" block act="retry" onClick={() => void resend()} disabled={busy || wait > 0}>
            {wait > 0 ? `Send a new code (${wait})` : "Send a new code"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            block
            onClick={() => {
              setError(null);
              move("form");
            }}
            disabled={busy}
          >
            Change my email
          </Button>
        </form>
      </>
    );
  }

  return (
    <>
      <h1 className="signin__title">
        Join <Swash>free</Swash>.
      </h1>
      <PriceCard />
      <form className="signin__form" onSubmit={submit} noValidate>
        <div className="field">
          <label className="field__label" htmlFor={`${id}-e`}>
            Email
          </label>
          <input
            id={`${id}-e`}
            className="input"
            type="email"
            autoComplete="username"
            inputMode="email"
            autoCapitalize="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor={`${id}-p`}>
            Choose a password
          </label>
          <PasswordInput
            id={`${id}-p`}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-describedby={`${id}-rules`}
          />
          <ul className="welcome__checks signup-rules" id={`${id}-rules`} aria-label="Password rules">
            {checks.map((c) => (
              <li key={c.id} className={c.ok ? "is-ok" : ""}>
                <span className="welcome__tick" aria-hidden="true">
                  {c.ok ? <Icon name="check" size={14} /> : null}
                </span>
                <span>{c.label}</span>
                <span className="sr-only">{c.ok ? " done" : " not yet"}</span>
              </li>
            ))}
          </ul>
        </div>
        {/* Never ticked for the person. Ticking it is the whole price. */}
        <label className={`consent-box${ticked ? " is-on" : ""}`} data-act="tick">
          <input
            type="checkbox"
            checked={ticked}
            onChange={(e) => {
              setTicked(e.target.checked);
              setError(null);
              if (e.target.checked) tick.play();
            }}
          />
          <span className="consent-box__mark" aria-hidden="true">
            {ticked ? <Icon name="check" size={18} /> : null}
          </span>
          <span className="consent-box__text">{CONSENT_CHECKBOX}</span>
        </label>
        <p className="field__hint" data-testid="signup-terms">
          {CONSENT_PARTS.terms}
        </p>
        <ConsentDetails />
        {error ? (
          <p className="form-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </p>
        ) : null}
        <Button type="submit" variant="primary" size="lg" block loading={busy} icon="key" act={go} disabled={!ticked}>
          <PressLabel state={busy ? "busy" : "idle"} busy="Signing up…">Sign up</PressLabel>
        </Button>
        {!ticked ? (
          <p className="field__hint signup-off" role="status">
            Tick the box to sign up
          </p>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          block
          disabled={busy}
          onClick={() => {
            setError(null);
            move("code");
          }}
        >
          I already have a code
        </Button>
      </form>
    </>
  );
}

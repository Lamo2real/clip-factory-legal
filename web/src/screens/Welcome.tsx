// The page the invitation email's button opens (docs/CONTRACTS.md §109.6). Two big steps and a celebration:
//   1. "Hi, welcome!": the email and the code from the email are already filled in. When the link carried both, the
//      page signs them in by itself ("Just click the link"); the form with "Let's go" is only the fallback.
//   2. "Pick a password": a checklist that ticks itself, "Make one for me", and "Save and start".
// It is public (no session yet). The link's #fragment is read once and wiped from the address bar (lib/welcomeLink.ts).
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import "../styles/users.css";
import { auth, accountPaused, challengeExpired, CHALLENGE_EXPIRED, inviteProblem, PAUSED_NOTE, authProblem, signInInvite, passwordProblem } from "../lib/auth.ts";
import { celebrate } from "../lib/celebrate.ts";
import { copyText, readClipboard } from "../lib/clipboard.ts";
import { useAction } from "../lib/motion.ts";
import { cleanCode, generatePassword, passwordChecks, takeWelcomeLink, type WelcomeLink } from "../lib/welcomeLink.ts";
import { ClipMark } from "../components/ClipMark.tsx";
import { DoneTick } from "../components/DoneTick.tsx";
import { Icon } from "../components/Icon.tsx";
import { Button, Swash } from "../components/ui.tsx";
import { PressLabel } from "../lib/press.tsx";
import { PasteFlash } from "./settings/PasteFlash.tsx";

type Step = "hello" | "password" | "done" | "paused";

/** How long the celebration shows before the app opens by itself (the button opens it at once). */
export const WELCOME_DONE_MS = 2200;

export function Welcome({ onDone, replaceSession }: { onDone: () => void; replaceSession?: () => Promise<void> }) {
  const [link] = useState<WelcomeLink>(takeWelcomeLink);
  const [step, setStep] = useState<Step>("hello");
  const [email, setEmail] = useState(link.email);
  const [code, setCode] = useState(link.code);
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const id = useId();
  // The code the link carried, and the second way to read it, are only good until the person edits the field.
  const edited = useRef(false);
  const go = useAction("next");
  const paste = useAction("paste");
  const copy = useAction("copy");
  const celebrateAt = useRef<HTMLDivElement>(null);
  // The link carried both the email and the code: sign in at once. Only once, even when React runs effects twice.
  const autoStart = !!link.email && !!link.code;
  const [auto, setAuto] = useState(autoStart);
  const autoRan = useRef(false);

  // Opening the app after the celebration: by itself, and at once from the button.
  useEffect(() => {
    if (step !== "done") return;
    const el = celebrateAt.current;
    celebrate(el, { size: "big", tap: true });
    const t = setTimeout(onDone, WELCOME_DONE_MS);
    return () => clearTimeout(t);
  }, [step, onDone]);

  useEffect(() => {
    if (!autoStart || autoRan.current) return;
    autoRan.current = true;
    void run().finally(() => setAuto(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function start(e: FormEvent) {
    e.preventDefault();
    void run();
  }

  async function run() {
    setError(null);
    const who = email.trim();
    const secret = cleanCode(code);
    if (!who || !secret) {
      setError(!who ? "Type the email the invitation came to." : "Paste the code from your email.");
      go.fail();
      return;
    }
    setBusy(true);
    try {
      // Someone is already signed in on this device: they are signed out first, so the invitation is not mixed up
      // with their session.
      if (replaceSession) await replaceSession();
      const next = await signInInvite(who, secret, edited.current ? null : link.altCode);
      if (next.kind === "new_password") {
        setStep("password");
        setCode("");
      } else {
        // Already has a password: a second tap on an old email. They are in.
        setStep("done");
      }
    } catch (err) {
      go.fail();
      if (accountPaused(err)) setStep("paused");
      else setError(inviteProblem(err));
    } finally {
      setBusy(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const problem = passwordProblem(password);
    if (problem) {
      setError(problem);
      go.fail();
      return;
    }
    setBusy(true);
    try {
      await auth().setNewPassword(password);
      setPassword("");
      setStep("done");
    } catch (err) {
      go.fail();
      if (accountPaused(err)) setStep("paused");
      else if (challengeExpired(err)) {
        // The first step's session only lives a few minutes: go back to it, with the code still to paste.
        setStep("hello");
        setPassword("");
        setError(CHALLENGE_EXPIRED);
      } else setError(authProblem(err));
    } finally {
      setBusy(false);
    }
  }

  // Each paste lights the box once (styles/setup.css .paste-flash).
  const [flash, setFlash] = useState(0);
  async function pasteCode() {
    const text = await readClipboard();
    if (text === null || !cleanCode(text)) {
      paste.fail();
      setError("Your phone would not let us. Press and hold in the box, then tap Paste.");
      return;
    }
    edited.current = true;
    setCode(cleanCode(text));
    setError(null);
    setFlash((n) => n + 1);
    paste.play();
  }

  async function copyPassword() {
    const ok = await copyText(password);
    if (ok) {
      copy.play();
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } else copy.fail();
  }

  const checks = passwordChecks(password);

  return (
    <main className="signin welcome" id="main">
      <section className="signin__card glass glass--lead welcome__card" aria-labelledby={`${id}-t`} data-step={step}>
        <div className="brand brand--large" aria-hidden="true">
          <ClipMark />
          <span className="brand__name">
            Clip <em>Factory</em>
          </span>
        </div>

        {step === "paused" ? (
          <div className="welcome__calm" role="status">
            <Icon name="lock" size={34} />
            <h1 className="signin__title" id={`${id}-t`}>
              Taking a <Swash>break</Swash>.
            </h1>
            <p className="signin__lede">{PAUSED_NOTE}</p>
          </div>
        ) : step === "done" ? (
          <div className="welcome__done" ref={celebrateAt}>
            <DoneTick size={72} />
            <h1 className="signin__title" id={`${id}-t`}>
              You are <Swash>in</Swash>!
            </h1>
            <p className="signin__lede">Your Clip Factory is ready.</p>
            <Button variant="primary" size="lg" block iconAfter="chevronRight" onClick={onDone}>
              Open Clip Factory
            </Button>
          </div>
        ) : step === "hello" ? (
          <>
            <h1 className="signin__title" id={`${id}-t`}>
              Hi, <Swash>welcome</Swash>!
            </h1>
            <p className="signin__lede">{auto ? "Signing you in…" : "One tap and you are in."}</p>
            <form className="signin__form" onSubmit={start} noValidate hidden={auto}>
              <div className="field">
                <label className="field__label" htmlFor={`${id}-e`}>
                  Your email
                </label>
                <input
                  id={`${id}-e`}
                  className="input"
                  type="email"
                  autoComplete="username"
                  inputMode="email"
                  value={email}
                  readOnly={!!link.email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field__label" htmlFor={`${id}-c`}>
                  Your secret code
                </label>
                <div className="welcome__code">
                  <input
                    id={`${id}-c`}
                    className="input welcome__code-input"
                    type="text"
                    autoComplete="one-time-code"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="From your email"
                    value={code}
                    onChange={(e) => {
                      edited.current = true;
                      setCode(e.target.value);
                    }}
                  />
                  {flash ? <PasteFlash key={flash} /> : null}
                  {/* Nothing came with the link: a big Paste button (dropping the text on the box works too). */}
                  {!code ? (
                    <Button type="button" variant="glass" icon="paste" act={paste} playOnClick={false} onClick={pasteCode}>
                      Paste
                    </Button>
                  ) : null}
                </div>
              </div>
              {error ? (
                <p className="form-error" role="alert">
                  <Icon name="alert" size={18} />
                  <span>{error}</span>
                </p>
              ) : null}
              <Button type="submit" variant="primary" size="lg" block loading={busy} act={go}>
                <PressLabel state={busy ? "busy" : "idle"} busy="Opening…">Let's go</PressLabel>
              </Button>
            </form>
          </>
        ) : (
          <>
            <h1 className="signin__title" id={`${id}-t`}>
              Pick a <Swash>password</Swash>.
            </h1>
            <p className="signin__lede">Only you will know it.</p>
            <form className="signin__form" onSubmit={save} noValidate>
              <div className="field">
                <label className="field__label" htmlFor={`${id}-p`}>
                  Your new password
                </label>
                <input
                  id={`${id}-p`}
                  className="input welcome__pw"
                  type={shown ? "text" : "password"}
                  autoComplete="new-password"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby={`${id}-rules`}
                />
                <div className="welcome__tools">
                  <Button
                    type="button"
                    size="sm"
                    variant="glass"
                    icon="sparkle"
                    act="add"
                    onClick={() => {
                      setPassword(generatePassword());
                      setShown(true);
                      setError(null);
                    }}
                  >
                    Make one for me
                  </Button>
                  <Button type="button" size="sm" variant="ghost" icon="eye" act="blink" aria-pressed={shown} onClick={() => setShown((v) => !v)}>
                    {shown ? "Hide" : "Show"}
                  </Button>
                  {password ? (
                    <Button type="button" size="sm" variant="ghost" icon="copy" act={copy} playOnClick={false} onClick={copyPassword}>
                      {copied ? "Copied!" : "Copy"}
                    </Button>
                  ) : null}
                </div>
              </div>
              <ul className="welcome__checks" id={`${id}-rules`} aria-label="Password rules">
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
              {error ? (
                <p className="form-error" role="alert">
                  <Icon name="alert" size={18} />
                  <span>{error}</span>
                </p>
              ) : null}
              <Button type="submit" variant="primary" size="lg" block loading={busy} icon="key" act={go}>
                <PressLabel state={busy ? "busy" : "idle"} busy="Saving…">Save and start</PressLabel>
              </Button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}

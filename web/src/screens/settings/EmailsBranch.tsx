// Settings › App & account › Emails (docs/CONTRACTS.md §112). Owner only. Three glass panels: what is left to do before
// emails can go out (one calm card with the exact steps, until the owner's sending domain and Amazon's production
// access exist), the Write box (subject, a small editor, Preview, "Send a test to me", "Send to everyone (N)" behind a
// count sheet) and the emails already sent. Writing and previewing always work; sending stays off until it is set up.
import { useId, useRef, useState } from "react";
import "../../styles/signup.css";
import { api } from "../../api/index.ts";
import { ApiError, friendlyMessage } from "../../api/errors.ts";
import type { MailCampaign, MailSettings, MailStatus, MailStep } from "../../api/types.ts";
import { Icon } from "../../components/Icon.tsx";
import { Sheet } from "../../components/Sheet.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { Button, ErrorPanel, Skeleton } from "../../components/ui.tsx";
import { useSessionIfAny } from "../../app/session.tsx";
import { celebrate } from "../../lib/celebrate.ts";
import { useCopy } from "../../lib/clipboard.ts";
import { useLoad } from "../../lib/hooks.ts";
import { Apple, Panel, Section } from "./parts.tsx";
import { bodyEmpty, clearRichText, RichText } from "./emails/RichText.tsx";
import { PressLabel, usePressState } from "../../lib/press.tsx";

export const SUBJECT_MAX = 150;

export function EmailsBranch() {
  const session = useSessionIfAny();
  if (session?.me?.role === "member") return <p className="field__hint">This page is for the person who runs Clip Factory.</p>;
  return <Emails />;
}

function Emails() {
  const status = useLoad<MailStatus>(() => api().mailStatus(), "", "mail-status");
  const camps = useLoad<MailCampaign[]>(() => api().listCampaigns(), "", "mail-campaigns");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const write = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const ready = status.data?.ready ?? false;

  return (
    <>
      <Panel>
        <Section id="emails-setup" title="Sending" leaf="What is left to do before emails can go out.">
          {status.error && !status.data ? (
            <ErrorPanel message={status.error} onRetry={() => void status.reload()} />
          ) : !status.data ? (
            <Skeleton className="line-skel" />
          ) : (
            <Setup status={status.data} onCheck={() => status.reload()} />
          )}
        </Section>
      </Panel>
      <Panel>
        <Apple id="mail" wide>
          <div className="mail-write" ref={write}>
            <WriteBox
              subject={subject}
              body={body}
              onSubject={setSubject}
              onBody={setBody}
              ready={ready}
              count={status.data?.subscribers ?? 0}
              onSent={(n) => {
                clearRichText(write.current);
                setSubject("");
                setBody("");
                void camps.reload();
                void status.reload();
                toast.success(`Sending to ${n} ${n === 1 ? "person" : "people"}.`);
              }}
            />
          </div>
        </Apple>
      </Panel>
      <Panel>
        <Section id="emails-sent" title="Sent emails" leaf="Every email you sent, and how many got it.">
          {camps.error && !camps.data ? (
            <ErrorPanel message={camps.error} onRetry={() => void camps.reload()} />
          ) : !camps.data ? (
            <Skeleton className="line-skel" />
          ) : camps.data.length === 0 ? (
            <p className="field__hint">Nothing sent yet.</p>
          ) : (
            <ul className="mail-camps" aria-label="Sent emails">
              {camps.data.map((c) => (
                <li key={c.id} className="mail-camp">
                  <span className="mail-camp__subject user-text">{c.subject}</span>
                  <span className="mail-camp__counts">{campaignLine(c)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </Panel>
    </>
  );
}

/** "39 of 41 got it" (or "Sending… 12 of 41"), one line. */
export function campaignLine(c: Pick<MailCampaign, "status" | "total" | "sent" | "failed">): string {
  if (c.status === "sending") return `Sending… ${c.sent} of ${c.total}`;
  if (c.status === "failed") return `Stopped: ${c.sent} of ${c.total} got it`;
  return `${c.sent} of ${c.total} got it${c.failed ? ` · ${c.failed} failed` : ""}`;
}

// ---------- Sending (setup) ----------

function Setup({ status, onCheck }: { status: MailStatus; onCheck: () => Promise<void> }) {
  const [checking, setChecking] = useState(false);
  if (status.ready) {
    return (
      <div className="mail-step is-done" role="status">
        <p className="mail-step__head">
          <Icon name="checkCircle" size={20} />
          <span>Ready to send</span>
        </p>
        <p className="mail-step__text">{`${status.subscribers} ${status.subscribers === 1 ? "person is" : "people are"} on your list.`}</p>
        <SenderDetails />
      </div>
    );
  }
  return (
    <div className="mail-setup">
      <div className="mail-step" role="status">
        <p className="mail-step__head">
          <Icon name="info" size={20} />
          <span>Sending needs one setup step</span>
        </p>
      </div>
      <ol className="mail-steps" aria-label="Setup steps">
        {status.steps.map((s) => (
          <StepCard key={s.id} step={s} />
        ))}
      </ol>
      <SenderDetails />
      <Button
        variant="glass"
        icon="retry"
        act="retry"
        loading={checking}
        onClick={async () => {
          setChecking(true);
          try {
            await onCheck();
          } finally {
            setChecking(false);
          }
        }}
      >
        <PressLabel state={checking ? "busy" : "idle"}>Check again</PressLabel>
      </Button>
    </div>
  );
}

function StepCard({ step }: { step: MailStep }) {
  const copy = useCopy();
  const text = step.records ? step.records.map((r) => `${r.type}\t${r.name}\t${r.value}`).join("\n") : (step.copyText ?? "");
  return (
    <li className={`mail-step${step.done ? " is-done" : ""}`} data-step={step.id}>
      <p className="mail-step__head">
        <Icon name={step.done ? "checkCircle" : "clock"} size={20} />
        <span>{step.title}</span>
      </p>
      <p className="mail-step__text">{step.text}</p>
      {step.records && !step.done ? (
        <ul className="mail-step__records user-text">
          {step.records.map((r) => (
            <li key={r.name}>{`${r.type}  ${r.name}  →  ${r.value}`}</li>
          ))}
        </ul>
      ) : null}
      {!step.done && step.copyText ? <p className="mail-step__text user-text">{step.copyText}</p> : null}
      {!step.done && text ? (
        <div className="mail-actions">
          <Button size="sm" variant="glass" icon="copy" act={copy.act} playOnClick={false} onClick={() => void copy.copy(text)}>
            {copy.state === "copied" ? "Copied!" : "Copy"}
          </Button>
          {step.link ? (
            <Button
              size="sm"
              variant="glass"
              icon="external"
              onClick={() => window.open(step.link, "_blank", "noopener,noreferrer")}
            >
              Open AWS
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** The sender's name, a reply address and the postal address every email must carry. One fold. */
function SenderDetails() {
  const { data, setData } = useLoad<MailSettings>(() => api().getMailSettings(), "", "mail-settings");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const id = useId();
  const set = (k: keyof MailSettings, v: string) => setData((d) => (d ? { ...d, [k]: v } : d));

  const press = usePressState();
  async function save() {
    if (!data || busy) return false;
    setBusy(true);
    setError(null);
    try {
      setData(() => null);
      const next = await api().putMailSettings(data);
      setData(() => next);
      toast.success("Saved.");
      return true;
    } catch (e) {
      setData(() => data);
      setError(friendlyMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="cr-fold">
      <summary className="cr-fold__q">
        <Icon name="user" size={18} />
        <span>Your sender details</span>
        <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
      </summary>
      <div className="cr-fold__body">
        {!data ? (
          <Skeleton className="line-skel" />
        ) : (
          <>
            <div className="field">
              <label className="field__label" htmlFor={`${id}-n`}>
                Name people see
              </label>
              <input
                id={`${id}-n`}
                className="input"
                autoComplete="off"
                value={data.senderName}
                onChange={(e) => set("senderName", e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field__label" htmlFor={`${id}-r`}>
                Where replies go
              </label>
              <input
                id={`${id}-r`}
                className="input"
                type="email"
                autoComplete="off"
                value={data.replyTo}
                onChange={(e) => set("replyTo", e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field__label" htmlFor={`${id}-p`}>
                Your postal address
              </label>
              <textarea
                id={`${id}-p`}
                className="input"
                rows={2}
                autoComplete="off"
                value={data.postalAddress}
                onChange={(e) => set("postalAddress", e.target.value)}
              />
              <p className="field__hint">Every email must show it. It is the law.</p>
            </div>
            {error ? (
              <p className="form-error" role="alert">
                <Icon name="alert" size={18} />
                <span>{error}</span>
              </p>
            ) : null}
            <Button variant="primary" act="save" loading={busy} onClick={() => press.run(save)}>
              <PressLabel state={press.state}>Save</PressLabel>
            </Button>
          </>
        )}
      </div>
    </details>
  );
}

// ---------- Write ----------

function WriteBox({
  subject,
  body,
  onSubject,
  onBody,
  ready,
  count,
  onSent,
}: {
  subject: string;
  body: string;
  onSubject: (s: string) => void;
  onBody: (s: string) => void;
  ready: boolean;
  count: number;
  onSent: (n: number) => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState<"preview" | "test" | "send" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const sendButton = useRef<HTMLButtonElement>(null);
  const toast = useToast();

  const wrong = (): string | null => {
    if (!subject.trim()) return "Type a subject.";
    if (bodyEmpty(body)) return "Write something in the email.";
    return null;
  };
  const draft = () => ({ subject: subject.trim(), body });

  async function show() {
    const bad = wrong();
    setProblem(bad);
    if (bad) return false;
    setBusy("preview");
    try {
      setPreview((await api().mailPreview(draft())).html);
    } catch (e) {
      setProblem(friendlyMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  }
  async function test() {
    const bad = wrong();
    setProblem(bad);
    if (bad) return false;
    setBusy("test");
    try {
      await api().mailTest(draft());
      toast.success("A test is on its way to you.");
    } catch (e) {
      setProblem(friendlyMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  }
  async function send() {
    setBusy("send");
    try {
      const out = await api().mailSend({ ...draft(), count });
      setConfirm(false);
      onSent(out.recipients);
      celebrate(sendButton.current, { size: "big", tap: true });
    } catch (e) {
      setConfirm(false);
      setProblem(
        e instanceof ApiError && e.code === "conflict"
          ? "The list changed. Check the number and send again."
          : friendlyMessage(e),
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-s`}>
          Subject
        </label>
        <input
          id={`${id}-s`}
          className="input user-text"
          maxLength={SUBJECT_MAX}
          autoComplete="off"
          value={subject}
          onChange={(e) => onSubject(e.target.value)}
        />
      </div>
      <div className="field">
        <span className="field__label" id={`${id}-b`}>
          Email
        </span>
        <RichText label="Email" onChange={onBody} />
      </div>
      {problem ? (
        <p className="form-error" role="alert">
          <Icon name="alert" size={18} />
          <span>{problem}</span>
        </p>
      ) : null}
      {!ready ? <p className="field__hint">Sending is off until the setup above is done.</p> : null}
      <div className="mail-actions">
        <Button variant="glass" icon="eye" loading={busy === "preview"} onClick={() => void show()}>
          Preview
        </Button>
        <Button variant="glass" icon="paperclip" disabled={!ready} loading={busy === "test"} onClick={() => void test()}>
          <PressLabel state={busy === "test" ? "busy" : "idle"}>Send a test to me</PressLabel>
        </Button>
        <Button
          ref={sendButton}
          variant="primary"
          icon="share"
          act="send"
          disabled={!ready || count === 0}
          loading={busy === "send"}
          onClick={() => {
            const bad = wrong();
            setProblem(bad);
            if (!bad) setConfirm(true);
            return !bad;
          }}
        >
          {`Send to everyone (${count})`}
        </Button>
      </div>
      {preview !== null ? (
        <Sheet
          title="Preview"
          onClose={() => setPreview(null)}
          actions={
            <Button variant="primary" onClick={() => setPreview(null)}>
              Done
            </Button>
          }
        >
          {/* sandbox with nothing allowed: no scripts, no forms, no links that open. It only shows. */}
          <iframe className="mail-preview" title="How the email will look" sandbox="" srcDoc={preview} />
        </Sheet>
      ) : null}
      {confirm ? (
        <Sheet
          title={`Send to ${count} ${count === 1 ? "person" : "people"}?`}
          onClose={() => setConfirm(false)}
          actions={
            <>
              <Button variant="ghost" onClick={() => setConfirm(false)} disabled={busy === "send"}>
                Not yet
              </Button>
              <Button variant="primary" icon="share" act="send" loading={busy === "send"} onClick={() => void send()}>
                <PressLabel state={busy === "send" ? "busy" : "idle"}>{`Send to ${count}`}</PressLabel>
              </Button>
            </>
          }
        >
          <p className="user-text">{subject}</p>
          <p className="field__hint">
            It goes out now and cannot be taken back. People who leave the list before it reaches them are skipped.
          </p>
        </Sheet>
      ) : null}
    </>
  );
}

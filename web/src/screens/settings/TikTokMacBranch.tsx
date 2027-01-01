// Settings › Posting › Your Mac posts TikTok (docs/CONTRACTS.md §47.4): the switch and its line, when the Mac last
// checked in and how many clips wait for it (with Start my Mac again while it is paused, Open the stopped clip while it
// needs him, and Let them go while it holds older auto-posting clips), Send these to my Mac (the backlog: every clip
// that isn't on TikTok yet, campaign clips with TikTok's label), the TikTok login kept on the Mac with Change and
// Forget (§47.8), and how to stop it. GET /v1/tiktok/mac on open, on focus, every 60 s while open, after a post changes (its live news) and
// after the owner asked the Mac something (macChanged). Until TikTok approves the app the Mac is the only way to TikTok
// (ADR-86); the words are in lib/tiktokMac.ts.
import { forComputer } from "../../lib/computerWords.ts";
import { currentOs } from "../../lib/device.ts";
import { HELPER_MAC_OFF_INTRO, HELPER_MAC_OFF_LINE } from "../../lib/tiktokHelperDownload.ts";
import { noteHelperComputer, useSay } from "../../lib/helperComputer.ts";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api/index.ts";
import { friendlyMessage } from "../../api/errors.ts";
import type { Clip, MacHelper, MacLoginAction, Post, TikTokMacStatus } from "../../api/types.ts";
import { useSession } from "../../app/session.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { DrawIcon, Icon } from "../../components/Icon.tsx";
import { Button, ErrorPanel, Skeleton } from "../../components/ui.tsx";
import { CopyChip } from "./setup/bits.tsx";
import { timeWords } from "../../lib/autopost.ts";
import { usePoll } from "../../lib/hooks.ts";
import { useLiveEvents } from "../../lib/live.ts";
import { useAction } from "../../lib/motion.ts";
import {
  canSendToMac,
  clipLabel,
  helperLine,
  holdLine,
  loginBackLine,
  loginLine,
  loginRequestLine,
  MAC_LET_GO_BUTTON,
  MAC_LET_GO_PENDING,
  MAC_LET_GO_TOAST,
  MAC_LOGIN_FORGET_CONFIRM,
  MAC_RESUME_PENDING,
  MAC_OFF_LINE,
  MAC_ON_LINE,
  MAC_SEND_CONFIRM,
  MAC_SENT_WAITS,
  MAC_STOP_LINE,
  macHelperBeats,
  macOn,
  sendableLine,
  sendLabelLines,
  sendLots,
  sentLine,
  whenLine,
} from "../../lib/tiktokMac.ts";
import { MacStartAgain, OpenStoppedClip } from "../library/MacButtons.tsx";
import { MacHelperCard } from "./MacHelperCard.tsx";
import { Apple, AppleSwitch, Panel } from "./parts.tsx";
import "../../styles/autopost.css";

export const MAC_STATUS_EVERY_MS = 60_000;

/** The owner asked the Mac something (Start my Mac again, Let them go): every open view reads GET /v1/tiktok/mac again. */
export const MAC_CHANGED_EVENT = "cf:tiktok-mac";
export function macChanged(): void {
  window.dispatchEvent(new Event(MAC_CHANGED_EVENT));
}

export interface TikTokMacData {
  /** null until read, and on an api from before §47 (404). */
  status: TikTokMacStatus | null;
  error: string | null;
  reload: () => Promise<void>;
}

/**
 * GET /v1/tiktok/mac while `active`: at once, on focus, every 60 s, and soon after a post changes. The TikTok rows of
 * the Library, the clip page and Review read the Mac's last check-in from it (MacButtons.tsx); this page also its queue.
 */
export function useTikTokMac(active: boolean): TikTokMacData {
  const [status, setStatus] = useState<TikTokMacStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const next = await api().tiktokMacStatus();
      if (mine === seq.current) {
        noteHelperComputer(next.helper);
        setStatus(next);
        setError(null);
      }
    } catch (e) {
      if (mine === seq.current) setError(friendlyMessage(e));
      throw e;
    }
  }, []);
  const reload = useCallback(() => load().catch(() => undefined), [load]);
  useEffect(() => {
    if (!active) return;
    void reload();
    window.addEventListener("focus", reload);
    window.addEventListener(MAC_CHANGED_EVENT, reload);
    return () => {
      window.removeEventListener("focus", reload);
      window.removeEventListener(MAC_CHANGED_EVENT, reload);
    };
  }, [active, reload]);
  usePoll(load, active, MAC_STATUS_EVERY_MS);
  const soon = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(soon.current), []);
  useLiveEvents(
    (e) => {
      if (!active || e.type !== "post") return;
      clearTimeout(soon.current);
      soon.current = setTimeout(() => void reload(), 800);
    },
    () => {
      if (active) void reload();
    },
  );
  return { status: active ? status : null, error, reload };
}

/**
 * The clips Send these to my Mac takes (canSendToMac: kept, not on TikTok yet), oldest first, each with the label the
 * Mac posts it with (a campaign clip's Paid partnership, or the one ticked on Review: clipLabel).
 */
async function sendable(): Promise<{ clipId: string; label: string | null }[]> {
  const [clips, posts] = await Promise.all([api().listClips({ status: "all" }), api().listPosts()]);
  const by = new Map<string, Post[]>();
  for (const p of posts) by.set(p.clipId, [...(by.get(p.clipId) ?? []), p]);
  return clips
    .filter((c) => canSendToMac(c, by.get(c.clipId) ?? []))
    .sort((a: Clip, b: Clip) => (a.decidedAt ?? a.createdAt).localeCompare(b.decidedAt ?? b.createdAt))
    .map((c) => ({ clipId: c.clipId, label: clipLabel(c) }));
}

/**
 * Send these to my Mac (§47.2): one tap shows the confirm line, Yes sends them (25 at a time, without `now`, so they
 * wait as the backlog), Not now closes it. `clipIds`: the clips to send (oldest first). `waits`: the Mac never checked
 * in, so the confirm line and the toast say they wait for it (MAC_SENT_WAITS). `labels`: each clip's label (clipLabel),
 * so the confirm line says which go with TikTok's label. A clip the server refuses (a closed campaign) says why.
 */
export function SendToMac({
  clipIds,
  onSent,
  waits = false,
  labels = [],
}: {
  clipIds: readonly string[];
  onSent: () => void;
  waits?: boolean;
  labels?: readonly (string | null)[];
}) {
  const toast = useToast();
  const say = useSay();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const act = useAction("send");
  if (!clipIds.length && !asking) return null;

  async function send() {
    setBusy(true);
    try {
      let sent = 0;
      let why = "";
      for (const lot of sendLots(clipIds)) {
        const results = await api().sendToMac(lot);
        sent += results.filter((r) => r.sent).length;
        why ||= results.find((r) => !r.sent)?.reason ?? "";
      }
      setAsking(false);
      if (sent) toast.success(say(sentLine(sent, waits)));
      else {
        act.fail({ sound: false });
        toast.error(say(why || "Nothing could go to your Mac."));
      }
      onSent();
    } catch (e) {
      act.fail({ sound: false });
      toast.error(say(friendlyMessage(e)));
    } finally {
      setBusy(false);
    }
  }

  return asking ? (
    <div className="mac-send" role="group" aria-label={say("Send these to my Mac")}>
      <p className="mac-send__confirm">{say(MAC_SEND_CONFIRM)}</p>
      {sendLabelLines(labels).map((line) => (
        <p className="mac-send__confirm" key={line} data-mac="label">
          {say(line)}
        </p>
      ))}
      {waits ? <p className="mac-send__confirm">{say(MAC_SENT_WAITS)}</p> : null}
      <div className="mac-send__buttons">
        <Button variant="primary" icon="monitor" act={act} loading={busy} onClick={() => void send()}>
          Yes, send them
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => setAsking(false)}>
          Not now
        </Button>
      </div>
    </div>
  ) : (
    <Button variant="glass" icon="monitor" onClick={() => setAsking(true)}>
      {say("Send these to my Mac")}
    </Button>
  );
}

/**
 * The Mac never checked in: how to set it up (mac/tiktok-helper/README.md, "Setup"), right under that line, so this
 * page always says what to do next. The helper's own steps, typed in Terminal on the Mac.
 */
export const MAC_SETUP_STEPS: readonly { type: string; then?: string }[] = [
  { type: "cd ~/projects/clip-factory/mac/tiktok-helper", then: "Folder somewhere else? Type cd and a space, drag the tiktok-helper folder in, press Return." },
  { type: "./install.sh --no-start" },
  { type: 'node "$HOME/Library/Application Support/Clip Factory TikTok/app/src/cli.js" setup', then: "Log in to TikTok and to Clip Factory in the window that opens." },
  { type: "./install.sh" },
];

function MacSetUp() {
  // A person the owner invited gets the download card (§110); the owner keeps the Terminal steps he has always had.
  const member = useSession().me?.role === "member";
  if (member) return <MacHelperCard />;
  const terminal = (
    <div className="autopost__where" data-mac="setup">
      <p className="autopost__line">To set it up, open Terminal on your Mac. Copy each line, paste it there and press Return:</p>
      <ol className="autopost__where">
        {MAC_SETUP_STEPS.map((step, i) => (
          <li key={step.type}>
            {/* Ghost Copy buttons: this page's one vermilion is elsewhere (§20.5's copy feel, setup/bits). */}
            <CopyChip label={`Step ${i + 1}`} value={step.type} quiet />
            {step.then ? <span className="small"> {step.then}</span> : null}
          </li>
        ))}
      </ol>
      <p className="small">Your Mac checks in within a minute, and this page says so.</p>
    </div>
  );
  if (currentOs() !== "windows") return terminal;
  // On a Windows PC the download card comes first; the Mac's steps stay, one fold down.
  return (
    <>
      <MacHelperCard />
      <details className="cr-fold" data-mac="setup-mac">
        <summary className="cr-fold__q">
          <Icon name="info" size={18} />
          <span>Using a Mac instead?</span>
          <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
        </summary>
        <div className="cr-fold__body">{terminal}</div>
      </details>
    </>
  );
}

/** Moving to another computer: the card for the device in hand, folded, under the one already set up. */
function OtherComputer({ macPosts }: { macPosts: boolean }) {
  return (
    <details className="cr-fold" data-mac="other-computer">
      <summary className="cr-fold__q">
        <Icon name="monitor" size={18} />
        <span>Use another computer</span>
        <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
      </summary>
      <div className="cr-fold__body">
        <p className="autopost__line">Only one computer should post, so turn the old one off.</p>
        {macPosts ? (
          <div className="autopost__where" data-mac="mac-off">
            <p className="autopost__line">{HELPER_MAC_OFF_INTRO}</p>
            <CopyChip label="Terminal line" value={HELPER_MAC_OFF_LINE} quiet />
          </div>
        ) : null}
        <MacHelperCard />
      </div>
    </details>
  );
}

/** §47.8: Change TikTok login / Forget TikTok login. The Mac does it the next time it checks in. */
function MacLogin({ helper, onAsked }: { helper: MacHelper; onAsked: () => void }) {
  const toast = useToast();
  const say = useSay();
  const [busy, setBusy] = useState<MacLoginAction | null>(null);
  const [asking, setAsking] = useState(false);
  const line = loginLine(helper);
  const next = loginRequestLine(helper);

  async function ask(action: MacLoginAction) {
    setBusy(action);
    try {
      await api().tiktokMacLogin(action);
      toast.success(say(action === "change" ? "Your Mac asks for it in a minute." : "Your Mac forgets it in a minute."), { group: "tiktok-mac" });
      setAsking(false);
      onAsked();
    } catch (e) {
      toast.error(say(friendlyMessage(e)));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="autopost__where">
      {line ? <p className="autopost__line" data-mac="login">{say(line)}</p> : null}
      {next ? (
        <p className="autopost__line" role="status">
          {say(next)}
        </p>
      ) : null}
      {asking ? (
        <div className="mac-send" role="group" aria-label="Forget TikTok login">
          <p className="mac-send__confirm">{say(MAC_LOGIN_FORGET_CONFIRM)}</p>
          <div className="mac-send__buttons">
            <Button variant="primary" loading={busy === "forget"} onClick={() => void ask("forget")}>
              Yes, forget it
            </Button>
            <Button variant="ghost" disabled={busy !== null} onClick={() => setAsking(false)}>
              Not now
            </Button>
          </div>
        </div>
      ) : (
        <div className="mac-send__buttons">
          <Button variant="glass" icon="monitor" loading={busy === "change"} disabled={busy !== null} onClick={() => void ask("change")}>
            Change TikTok login
          </Button>
          {helper.login !== "none" ? (
            <Button variant="ghost" disabled={busy !== null} onClick={() => setAsking(true)}>
              Forget TikTok login
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** §47.11: while the Mac is held only for a TikTok login, one quiet line says it carries on by itself (else nothing). */
export function MacLoginBack({ helper }: { helper: MacHelper | null }) {
  const say = useSay();
  const line = loginBackLine(helper);
  return line ? (
    <p className="autopost__line" data-mac="login-back">
      {say(line)}
    </p>
  ) : null;
}

/**
 * Under the Mac's status line (D5): Start my Mac again while it is paused, Open the stopped clip while it needs him,
 * and its hold on older auto-posting clips with Let them go. Once asked, the line says the Mac does it at its next tick.
 */
function MacAsks({ helper }: { helper: MacHelper }) {
  const toast = useToast();
  const say = useSay();
  const [busy, setBusy] = useState(false);
  const act = useAction("send");
  async function letGo() {
    setBusy(true);
    try {
      await api().tiktokMacRequest("let_go");
      toast.success(say(MAC_LET_GO_TOAST), { group: "tiktok-mac" });
    } catch (e) {
      act.fail({ sound: false });
      toast.error(say(friendlyMessage(e)));
    } finally {
      setBusy(false);
      macChanged();
    }
  }
  // An older helper never reads Start my Mac again (macHelperBeats): then only its status line says it is paused.
  const paused = helper.state === "paused" && macHelperBeats(helper);
  const stoppedOn = helper.state === "needs_you" ? helper.needsYouClipId : undefined;
  const hold = helper.holdBefore;
  if (!paused && !stoppedOn && !hold) return null;
  return (
    <>
      {paused ? (
        helper.resumeRequest ? (
          <p className="autopost__line" role="status" data-mac="resume">
            {say(MAC_RESUME_PENDING)}
          </p>
        ) : (
          <div className="mac-send__buttons" data-mac="resume">
            <MacStartAgain size="md" />
          </div>
        )
      ) : null}
      {stoppedOn ? (
        <div className="mac-send__buttons" data-mac="stopped">
          <OpenStoppedClip href={`/clips/${stoppedOn}`} size="md" wide={false} />
        </div>
      ) : null}
      {hold ? (
        <>
          <p className="autopost__line" data-mac="hold">
            {say(holdLine(timeWords(hold)))}
          </p>
          {helper.letGoRequest ? (
            <p className="autopost__line" role="status">
              {say(MAC_LET_GO_PENDING)}
            </p>
          ) : (
            <div className="mac-send__buttons">
              <Button variant="glass" icon="monitor" act={act} loading={busy} onClick={() => void letGo()}>
                {say(MAC_LET_GO_BUTTON)}
              </Button>
            </div>
          )}
        </>
      ) : null}
    </>
  );
}

export function TikTokMacBranch() {
  const { me, saveSettings, refresh } = useSession();
  const toast = useToast();
  const say = useSay();
  const on = macOn(me?.settings);
  const { status, error, reload } = useTikTokMac(true);
  // When the Mac posts: with auto-posting (its next run), and at once on Upload.
  const [nextRunAt, setNextRunAt] = useState<string | null>(null);
  const autoOn = me?.settings?.autoPost?.on === true;
  useEffect(() => {
    if (!on || !autoOn) return;
    let live = true;
    api()
      .autoPostStatus()
      .then((a) => {
        if (live) setNextRunAt(a.nextRunAt);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [on, autoOn, status]);
  const [ids, setIds] = useState<{ clipId: string; label: string | null }[] | null>(null);
  const readSendable = useCallback(() => {
    sendable()
      .then(setIds)
      .catch(() => setIds([]));
  }, []);
  useEffect(() => {
    if (on) readSendable();
  }, [on, readSendable]);
  // Changed on another device: back here, the settings are read again too, so the switch shows what is saved.
  useEffect(() => {
    const again = () => void refresh().catch(() => undefined);
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [refresh]);

  if (!me)
    return (
      <Panel>
        <Skeleton className="line-skel" />
      </Panel>
    );

  async function turn(next: boolean) {
    const saved = await saveSettings({ tiktokMac: { on: next } });
    if (!saved) return;
    toast.success("Saved.", { group: "tiktok-mac" });
    void reload();
  }

  const waiting = status?.queue.filter((j) => j.state === "waiting").length ?? 0;
  return (
    <>
      <Panel>
        <Apple id="tiktok-mac-on">
          <AppleSwitch apple="tiktok-mac-on" checked={on} onChange={(next) => void turn(next)} />
        </Apple>
        <p className="apple-panel__note autopost__state" role="status">
          {say(on ? MAC_ON_LINE : MAC_OFF_LINE)}
        </p>
        {/* The one quiet line: on the glass, under the switch it is about. */}
        <p className="apple-panel__note mac-stop">{say(MAC_STOP_LINE)}</p>
      </Panel>

      <Panel>
        <Apple id="tiktok-mac-status" wide>
          {status ? (
            <div className="autopost__where">
              <p className="autopost__line" data-mac="helper">
                {/* The Mac checked in and all is well: its tick draws itself in once (shown at once under calm motion). */}
                {status.helper?.state === "ok" ? <DrawIcon name="checkCircle" size={18} className="icon autopost__tick" /> : null}
                {/* Never checked in, read on a Windows PC: it is this PC that gets set up. */}
                {!status.helper && currentOs() === "windows" ? forComputer(helperLine(null), "windows") : say(helperLine(status.helper))}
              </p>
              <MacLoginBack helper={status.helper} />
              {status.helper ? <MacAsks helper={status.helper} /> : <MacSetUp />}
              {on ? (
                <p className="autopost__line" data-mac="when">
                  {say(whenLine(autoOn, nextRunAt, waiting))}
                </p>
              ) : null}
            </div>
          ) : error ? (
            <ErrorPanel message={say(error)} onRetry={() => void reload()} />
          ) : (
            <Skeleton className="line-skel" />
          )}
        </Apple>
      </Panel>

      {status?.helper ? (
        <Panel>
          <Apple id="tiktok-mac-login" wide>
            <MacLogin helper={status.helper} onAsked={() => void reload()} />
          </Apple>
        </Panel>
      ) : null}

      {/* Not for the owner on his helper Mac: the download there would set it up as an invited person's (§130). */}
      {status?.helper && (me.role === "member" || currentOs() === "windows") ? <OtherComputer macPosts={status.helper.computer !== "windows"} /> : null}

      {on ? (
        <Panel>
          <Apple id="tiktok-mac-send" wide>
            {ids === null ? (
              <Skeleton className="line-skel" />
            ) : (
              <div className="autopost__where">
                <p className="autopost__line">{say(sendableLine(ids.length, waiting))}</p>
                <SendToMac
                  clipIds={ids.map((c) => c.clipId)}
                  labels={ids.map((c) => c.label)}
                  waits={!!status && !status.helper}
                  onSent={() => {
                    readSendable();
                    void reload();
                  }}
                />
              </div>
            )}
          </Apple>
        </Panel>
      ) : null}

    </>
  );
}

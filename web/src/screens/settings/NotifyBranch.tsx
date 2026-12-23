// Settings › App & account › Notifications (docs/CONTRACTS.md §32.8): turn notifications on for this device, pick
// which ones come, and send a test. On iPhone they only work inside the app on the Home Screen, so a Safari tab
// shows the Home Screen steps instead of a button that could never work.
import { useEffect, useState } from "react";
import { api, friendlyMessage } from "../../api/index.ts";
import type { NotifyChoices, PushDevice } from "../../api/types.ts";
import { useSession } from "../../app/session.tsx";
import { GetAppPanel } from "../../components/GetApp.tsx";
import { Icon } from "../../components/Icon.tsx";
import { Sheet } from "../../components/Sheet.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { Button, Pill, Skeleton } from "../../components/ui.tsx";
import { celebrate } from "../../lib/celebrate.ts";
import { currentOs } from "../../lib/device.ts";
import { badgeSupported } from "../../lib/badge.ts";
import { blockedHelp, deviceId, hideNotifyCard, notifyCardHidden, refreshPushState, syncPush, turnOff, turnOn, usePushState, type PushState } from "../../lib/push.ts";
import { Apple, AppleSwitch, Panel } from "./parts.tsx";
import { PressLabel } from "../../lib/press.tsx";

export const NOTIFY_DEFAULTS: NotifyChoices = { ready: true, stopped: true, resumed: false, steps: false, viral: true };

const STATE_PILL: Record<PushState, { text: string; tone: "success" | "neutral" }> = {
  on: { text: "On", tone: "success" },
  off: { text: "Off", tone: "neutral" },
  blocked: { text: "Off", tone: "neutral" },
  "needs-install": { text: "Not yet", tone: "neutral" },
  unsupported: { text: "Not here", tone: "neutral" },
};

export const NOT_READY_TEXT = "Notifications are not set up yet. They arrive with the next update.";
export const UNSUPPORTED_TEXT = "This browser can't show notifications. Try Safari, Chrome, Edge or Firefox.";
export const DESKTOP_TEXT = "The Mac and Windows app can't show notifications yet. Turn them on in Clip Factory on your phone, or in Safari or Chrome.";

/** "Your devices" (owner, 2026-11-29: "Nothing should not be deletable."): the other devices that get notifications. */
export const OTHER_DEVICES = "Your other devices";

function addedOn(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/**
 * The other devices that get notifications, each with Remove (this device has Turn off here). Folded: most days there
 * is nothing to do here. Nothing shows while there are none, or while the list can't be read.
 */
export function OtherDevices() {
  const toast = useToast();
  const [devices, setDevices] = useState<PushDevice[] | null>(null);
  const [asking, setAsking] = useState<PushDevice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => api().listPushDevices())
      .then((all) => live && setDevices(all))
      .catch(() => live && setDevices([]));
    return () => {
      live = false;
    };
  }, []);

  async function remove(device: PushDevice) {
    setAsking(null);
    setBusy(device.deviceId);
    try {
      await api().deletePushDevice(device.deviceId);
      setDevices((all) => (all ?? []).filter((d) => d.deviceId !== device.deviceId));
      toast.success(`${device.deviceLabel} won't get notifications now.`);
    } catch (e) {
      toast.error(friendlyMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const here = deviceId();
  const others = (devices ?? []).filter((d) => d.deviceId !== here);
  if (!others.length) return null;
  return (
    <details className="cr-fold notify-devices" data-notify="devices">
      <summary className="cr-fold__q">
        <Icon name="bell" size={18} />
        <span>
          {OTHER_DEVICES} ({others.length})
        </span>
        <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
      </summary>
      <ul className="cr-fold__body notify-devices__list">
        {others.map((d) => (
          <li key={d.deviceId} className="notify-devices__row" data-device={d.deviceId}>
            <span className="notify-devices__name">
              <strong className="user-text">{d.deviceLabel}</strong>
              {addedOn(d.createdAt) ? <small> · added {addedOn(d.createdAt)}</small> : null}
            </span>
            <Button variant="glass" size="sm" icon="trash" loading={busy === d.deviceId} onClick={() => setAsking(d)}>
              Remove
            </Button>
          </li>
        ))}
      </ul>
      {asking ? (
        <Sheet
          title={`Remove ${asking.deviceLabel}?`}
          onClose={() => setAsking(null)}
          actions={
            <>
              <Button icon="x" onClick={() => setAsking(null)}>
                Keep it
              </Button>
              <Button variant="danger" icon="trash" act="delete" onClick={() => void remove(asking)}>
                Remove
              </Button>
            </>
          }
        >
          <p>It stops getting notifications. Turn them on there again any time.</p>
        </Sheet>
      ) : null}
    </details>
  );
}

function inDesktopApp(): boolean {
  return typeof window !== "undefined" && !!(window as Window & { __CF_DESKTOP__?: unknown }).__CF_DESKTOP__;
}

/** "Turn on" (vermilion: the one action here) and what happened, in plain words. Also used by the job page card. */
export function useTurnOn() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Not async on purpose: turnOn() asks for permission in this same tap (iPhone forgets the tap after an await).
  // `from` is the tapped Turn on button: the win goes off there (pixel marks, burst, the success sound).
  function start(from?: Element | null): Promise<boolean> {
    setBusy(true);
    setNote(null);
    return turnOn()
      .then((result) => {
        if (result === "on") {
          celebrate(from ?? null, { size: "small", tap: true });
          toast.success("Notifications are on!");
          return true;
        }
        if (result === "blocked") setNote(blockedHelp(currentOs()));
        else if (result === "dismissed") setNote("No problem. Tap Turn on when you want them.");
        else if (result === "not-ready") setNote(NOT_READY_TEXT);
        else setNote(UNSUPPORTED_TEXT);
        return false;
      })
      .catch((e: unknown) => {
        toast.error(friendlyMessage(e));
        return false;
      })
      .finally(() => setBusy(false));
  }
  return { busy, note, start };
}

export function NotifyBranch() {
  const { me, saveSettings } = useSession();
  const state = usePushState();
  const toast = useToast();
  const { busy, note, start } = useTurnOn();
  const [testing, setTesting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const choices = { ...NOTIFY_DEFAULTS, ...me?.settings.notify };
  const os = currentOs();

  function choose(key: keyof NotifyChoices, on: boolean) {
    // `contentRewards`, `getPaid` and `earn` go back only when the API sent them (§38.19, §40.7): an older API refuses keys it
    // doesn't know.
    const next: NotifyChoices = { ...choices, [key]: on };
    // "A clip is a hit" (§77) is a default here, but it goes back only when the API sent it, like the others.
    if (typeof me?.settings.notify?.viral !== "boolean" && key !== "viral") delete next.viral;
    void saveSettings({ notify: next });
  }

  async function stop() {
    setStopping(true);
    try {
      await turnOff();
      toast.info("Notifications are off on this device.");
    } catch (e) {
      toast.error(friendlyMessage(e));
    } finally {
      setStopping(false);
    }
  }

  async function test() {
    setTesting(true);
    try {
      await api().sendTestPush(deviceId());
      toast.success("Sent. Look for it in a few seconds.");
      return true;
    } catch (e) {
      if ((e as { status?: number })?.status === 404) {
        // The server has no working copy of this device: say it again, and show what is true.
        const fixed = await syncPush(true);
        await refreshPushState();
        toast.info(fixed ? "Fixed it. Tap Send a test again." : "Notifications are off here. Tap Turn on.");
        return false;
      }
      toast.error(friendlyMessage(e));
      return false;
    } finally {
      setTesting(false);
    }
  }

  const pill = state ? STATE_PILL[state] : null;
  return (
    <>
      <Panel>
        <Apple id="notify-device" wide aside={pill ? <Pill tone={pill.tone} icon={state === "on" ? "check" : "bell"}>{pill.text}</Pill> : null}>
          <div className="notify-device" data-state={state ?? "loading"}>
            {state === null ? <Skeleton className="line-skel" /> : null}
            {state === "needs-install" ? (
              <>
                <p className="notify-device__lead">
                  <Icon name="phone" size={20} />
                  <span>Add Clip Factory to your Home Screen first. Then open it from there and tap Turn on.</span>
                </p>
                <GetAppPanel title="Add it to your Home Screen" />
              </>
            ) : null}
            {state === "unsupported" ? <p className="notify-device__note">{inDesktopApp() ? DESKTOP_TEXT : UNSUPPORTED_TEXT}</p> : null}
            {state === "off" ? (
              <div className="notify-device__row">
                <Button variant="primary" size="lg" icon="bell" loading={busy} onClick={(e) => start(e.currentTarget)}>
                  <PressLabel state={busy ? "busy" : "idle"}>Turn on</PressLabel>
                </Button>
              </div>
            ) : null}
            {state === "on" ? (
              <>
                <p className="notify-device__on">
                  <Icon name="checkCircle" size={20} />
                  <span>This device gets them, even when Clip Factory is closed.</span>
                </p>
                <div className="notify-device__row">
                  <Button variant="glass" size="sm" icon="x" loading={stopping} onClick={() => void stop()}>
                    Turn off here
                  </Button>
                </div>
              </>
            ) : null}
            <p className="notify-device__note" role="status">
              {state === "blocked" ? (note ?? blockedHelp(os)) : note}
            </p>
            {state === null ? null : <OtherDevices />}
          </div>
        </Apple>
      </Panel>
      <Panel>
        {(["ready", "stopped", "resumed", "steps"] as const).map((key) => (
          <Apple key={key} id={`notify-${key}`}>
            {me ? <AppleSwitch apple={`notify-${key}`} checked={choices[key]} onChange={(v) => choose(key, v)} /> : <Skeleton className="line-skel" />}
          </Apple>
        ))}
        {/* Content Rewards news (§38.11): only once the API knows the choice, so an older API never refuses it. */}
        {me && me.role !== "member" && typeof me.settings.notify?.contentRewards === "boolean" ? (
          <Apple id="notify-contentrewards">
            <AppleSwitch apple="notify-contentrewards" checked={me.settings.notify.contentRewards} onChange={(v) => choose("contentRewards", v)} />
          </Apple>
        ) : null}
        {/* Money on hold or sent to your bank (§40.7): the same rule, only once the API knows the choice. */}
        {me && me.role !== "member" && typeof me.settings.notify?.getPaid === "boolean" ? (
          <Apple id="notify-getpaid">
            <AppleSwitch apple="notify-getpaid" checked={me.settings.notify.getPaid} onChange={(v) => choose("getPaid", v)} />
          </Apple>
        ) : null}
        {/* Ready to earn (docs/CONTRACTS.md §58): the same rule, only once the API knows the choice. */}
        {me && me.role !== "member" && typeof me.settings.notify?.earn === "boolean" ? (
          <Apple id="notify-earning">
            <AppleSwitch apple="notify-earning" checked={me.settings.notify.earn} onChange={(v) => choose("earn", v)} />
          </Apple>
        ) : null}
        {/* A clip is a hit (docs/CONTRACTS.md §77): the same rule, only once the API knows the choice. */}
        {me && typeof me.settings.notify?.viral === "boolean" ? (
          <Apple id="notify-viral">
            <AppleSwitch apple="notify-viral" checked={me.settings.notify.viral} onChange={(v) => choose("viral", v)} />
          </Apple>
        ) : null}
        <Apple id="notify-badge" aside={<Pill tone={badgeSupported() && state === "on" ? "success" : "neutral"}>{badgeSupported() ? (state === "on" ? "On" : "With notifications") : "Not here"}</Pill>} />
        <Apple id="notify-test">
          <Button variant="glass" icon="bell" loading={testing} disabled={state !== "on"} onClick={() => test()}>
            <PressLabel state={testing ? "busy" : "idle"}>Send a test</PressLabel>
          </Button>
        </Apple>
      </Panel>
      <Panel>
        <Apple id="notify-lock-screen" wide />
      </Panel>
    </>
  );
}

/**
 * "Get told when clips are ready" on a working job's page: once, until it is turned on or "Not now". Only where
 * notifications can be turned on right here (never in a Safari tab on iPhone: Settings shows the Home Screen steps).
 */
export function NotifyCard() {
  const state = usePushState();
  const { busy, note, start } = useTurnOn();
  const [hidden, setHidden] = useState(notifyCardHidden);
  if (hidden || (state !== "off" && !note)) return null;
  function later() {
    hideNotifyCard();
    setHidden(true);
  }
  return (
    <div className="notify-card">
      <p className="notify-card__text">
        <Icon name="bell" size={20} />
        <span>Get told when your clips are ready, even with the app closed.</span>
      </p>
      <div className="notify-card__row">
        {state === "off" ? (
          <Button variant="primary" icon="bell" loading={busy} onClick={(e) => start(e.currentTarget).then((on) => on && later())}>
            <PressLabel state={busy ? "busy" : "idle"}>Turn on</PressLabel>
          </Button>
        ) : null}
        <Button variant="ghost" onClick={later}>
          Not now
        </Button>
      </div>
      <p className="notify-device__note" role="status">
        {note}
      </p>
    </div>
  );
}

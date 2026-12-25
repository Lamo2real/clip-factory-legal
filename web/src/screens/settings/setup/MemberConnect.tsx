// What a person the owner invited sees for a platform (docs/CONTRACTS.md §110): one big Connect button and the one thing
// they need first (a channel, a pro account, a Page). No developer keys, no steps, no consoles, never the owner: the one
// developer app is the owner's and shared. A quiet "Use my own keys" sits under it, and where one tap is not possible
// the button is Set up (§124). TikTok is different: it posts from their own Mac (TikTokMacCard).
import type { Platform, PlatformSetup } from "../../../api/types.ts";
import { Icon } from "../../../components/Icon.tsx";
import { Button } from "../../../components/ui.tsx";
import { GUIDES } from "../../../setup/index.ts";
import { gateLine } from "../../../setup/index.ts";
import { PressLabel } from "../../../lib/press.tsx";
import { needsGuide } from "./ownKeys.tsx";

/** The one thing a person needs before pressing Connect, in a few words. */
export const MEMBER_NEEDS: Record<Platform, string> = {
  youtube: "You need a YouTube channel.",
  tiktok: "You need a TikTok account.",
  instagram: "You need a pro Instagram account (creator or business).",
  facebook: "You need a Facebook Page you manage.",
  x: "You need an X account.",
};

/** The state line on a platform's card for a member. */
export function memberLine(platform: Platform, setup: PlatformSetup | null | undefined): string {
  if (!setup) return "Checking…";
  const a = setup.account;
  if (a.status === "needs_reconnect") return "Needs you: connect again";
  if (a.status === "choose_account") return "Needs you: pick an account";
  if (a.status === "connected") {
    const who = a.handle ?? a.name;
    if (platform === "tiktok" && a.source === "mac") return who ? `Your Mac posts as ${who}` : "Your Mac posts for you";
    return who ? `Connected as ${who}` : "Connected";
  }
  return platform === "tiktok" ? "Posts from your Mac" : "Not connected";
}

export function MemberConnect({
  platform,
  setup,
  connecting,
  onConnect,
  switching,
  onOwnKeys,
}: {
  platform: Platform;
  setup: PlatformSetup;
  connecting: boolean;
  onConnect: () => void;
  switching: boolean;
  onOwnKeys: () => void;
}) {
  const name = GUIDES[platform].name;
  const available = setup.keys.saved; // the owner's one developer app exists
  const connected = setup.account.status === "connected";
  // Only the gate that tells the truth about who can see a post (Meta's apps are not Live yet).
  const gate = setup.gates.find((g) => g.key === "app_live" && g.state !== "ok");
  return (
    <section className="member-connect glass" data-help="member-connect" aria-label={`Connect ${name}`}>
      {connected ? null : <p className="member-connect__need">{MEMBER_NEEDS[platform]}</p>}
      {platform === "youtube" && !connected && !needsGuide(setup) ? (
        <p className="gstep__note">Google says it has not verified this app? Press <strong>Advanced</strong>, then <strong>Go to … (unsafe)</strong>.</p>
      ) : null}
      <div className="member-connect__go">
        {needsGuide(setup) ? (
          <Button variant="primary" size="lg" loading={switching} onClick={onOwnKeys} data-member="own-setup">
            {`Set up ${name}`}
          </Button>
        ) : (
          <Button variant={connected ? "glass" : "primary"} size="lg" icon="link" act="connect" loading={connecting} disabled={!available} onClick={onConnect}>
            <PressLabel state={connecting ? "busy" : "idle"}>{connected ? "Connect again" : `Connect ${name}`}</PressLabel>
          </Button>
        )}
        {setup.keysMode && !needsGuide(setup) ? (
          <Button variant="ghost" size="sm" loading={switching} onClick={onOwnKeys} data-member="own-keys">
            Use my own keys
          </Button>
        ) : null}
        {!available && !needsGuide(setup) ? <p className="gstep__note">{name} isn&apos;t available yet.</p> : null}
        {connected ? (
          <p className="gstep__note is-ok">
            <Icon name="checkCircle" size={18} />
            Connected as {setup.account.handle ?? setup.account.name ?? name}.
          </p>
        ) : null}
      </div>
      {gate ? (
        <p className={`gate-line is-${gate.state}`} role="status">
          <Icon name="info" size={18} />
          <span>{gateLine(gate, { platform })}</span>
        </p>
      ) : null}
    </section>
  );
}

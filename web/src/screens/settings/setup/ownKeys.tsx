// A person's own developer app (docs/CONTRACTS.md §124): which way a platform is set up, the switch between the two
// ways, and the short overview at the top of Set up posting (§125).
import { useState } from "react";
import { api } from "../../../api/index.ts";
import { friendlyMessage } from "../../../api/errors.ts";
import type { KeysMode, Platform, PlatformSetup } from "../../../api/types.ts";
import { Icon } from "../../../components/Icon.tsx";
import { PlatformMark } from "../../../components/PlatformMark.tsx";
import { useToast } from "../../../components/Toasts.tsx";
import { navigate } from "../../../lib/router.ts";
import { GUIDES } from "../../../setup/index.ts";

/** One tap is not possible here: the guided steps are the way (their own keys, or nothing shared to connect with). */
export function needsGuide(setup: PlatformSetup | null | undefined): boolean {
  if (!setup) return false;
  return setup.keysMode === "own" || (setup.sharedAvailable === false && setup.account.status === "not_connected");
}

/** Stores the way and opens the platform's page. */
export function useKeysMode(put: (next: PlatformSetup) => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function pick(platform: Platform, mode: KeysMode) {
    setBusy(true);
    try {
      put(await api().setKeysMode(platform, mode));
      navigate(`/settings/posting/setup/${platform}`);
    } catch (e) {
      toast.error(friendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, pick };
}

// Facebook before Instagram: Instagram needs a Page.
const BEFORE: [Platform, string][] = [
  ["youtube", "Free. Need: a Google account and a channel."],
  ["facebook", "Free. Need: a Page you control."],
  ["instagram", "Free. Need: a Creator or Business account linked to that Page."],
  ["tiktok", "Free. Need: a TikTok account. TikTok then checks (often 1 to 3 weeks for public posts)."],
  ["x", "Costs money: about $1.50 for 100 clips. Need: a card."],
];

/** `need`: the places this person sets up step by step (the owner: all five). Nothing when TikTok is the only one: the
 * Mac way needs no steps. */
export function BeforeYouStart({ need = BEFORE.map(([p]) => p) }: { need?: readonly Platform[] }) {
  if (!need.some((p) => p !== "tiktok")) return null;
  const minutes = need.reduce((n, p) => n + GUIDES[p].minutes, 0);
  return (
    <div className="setup-before glass" data-help="setup-before">
      <p className="setup-before__line">{minutes >= 105 ? `About ${Math.round(minutes / 60)} hours` : `About ${minutes} minutes`} in all. Stop any time.</p>
      <details className="cr-fold">
        <summary className="cr-fold__q">
          <Icon name="info" size={18} />
          <span>Before you start</span>
          <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
        </summary>
        <div className="cr-fold__body">
          <ul className="setup-before__list">
            {BEFORE.filter(([p]) => need.includes(p)).map(([p, line]) => (
              <li key={p}>
                <PlatformMark platform={p} size={18} />
                <span>
                  <strong>{GUIDES[p].name}</strong>, {GUIDES[p].minutes} minutes. {line}
                </span>
              </li>
            ))}
          </ul>
          <p>Use one computer and one browser.</p>
        </div>
      </details>
    </div>
  );
}

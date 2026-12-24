// Settings › Posting › Set up posting for a person the owner invited (docs/CONTRACTS.md §110): one glass card per place
// with one big Connect button. No ring of steps, no developer keys, no Skip, no Content Rewards. TikTok has no Connect:
// its card opens the Mac helper. A connected place shows who it is as, and the card opens its page (Disconnect).
import { api } from "../../../api/index.ts";
import { friendlyMessage } from "../../../api/errors.ts";
import type { Platform } from "../../../api/types.ts";
import { Icon } from "../../../components/Icon.tsx";
import { PlatformMark } from "../../../components/PlatformMark.tsx";
import { useToast } from "../../../components/Toasts.tsx";
import { A, Button, ErrorPanel, Skeleton } from "../../../components/ui.tsx";
import { staggerStyle } from "../../../lib/drawIn.tsx";
import { GUIDES, SETUP_ORDER } from "../../../setup/index.ts";
import { MEMBER_NEEDS, memberLine } from "./MemberConnect.tsx";
import { setupPath } from "./SetupList.tsx";
import { useConnecting } from "./useConnecting.ts";
import { useSetup } from "./useSetup.ts";
import { PressLabel } from "../../../lib/press.tsx";

function MemberCard({ platform, index }: { platform: Platform; index: number }) {
  const { data } = useSetup();
  const toast = useToast();
  const guide = GUIDES[platform];
  const setup = data?.platforms.find((p) => p.platform === platform) ?? null;
  const { connecting, start, opened, stop } = useConnecting(setup?.account);
  const connected = setup?.account.status === "connected";
  const available = !setup || setup.keys.saved;
  async function connect() {
    start();
    try {
      const { authorizeUrl } = await api().connectAccount(platform);
      if (!/^https:\/\//.test(authorizeUrl) && !authorizeUrl.startsWith("/mock-oauth/")) throw new Error("bad authorize url");
      location.assign(authorizeUrl);
      opened();
    } catch (e) {
      toast.error(friendlyMessage(e));
      stop();
    }
  }
  const line = memberLine(platform, setup);
  const inner = (
    <>
      <span className={`setup-card__mark is-${platform}`}>
        <PlatformMark platform={platform} size={28} />
      </span>
      <span className="setup-card__text">
        <span className="setup-card__name">{guide.name}</span>
        <span className="setup-card__state">{line}</span>
        {connected ? null : <span className="setup-card__time">{MEMBER_NEEDS[platform]}</span>}
      </span>
    </>
  );
  const needsConnect = !connected && platform !== "tiktok";
  return (
    <li className="setup-card-wrap glass member-card" style={staggerStyle(index)}>
      {data ? (
        <>
          <A href={setupPath(platform)} className={`setup-card${setup?.ready ? " is-ready" : ""}`} data-platform={platform} data-help={`setup-${platform}`}>
            {inner}
            {needsConnect ? null : <Icon name="chevronRight" size={20} className="icon setup-card__go" />}
          </A>
          {needsConnect ? (
            <p className="setup-card__skip member-card__go">
              <Button variant="primary" size="lg" icon="link" act="connect" loading={connecting} disabled={!available} onClick={() => void connect()} data-member="connect">
                <PressLabel state={connecting ? "busy" : "idle"}>{`Connect ${guide.name}`}</PressLabel>
              </Button>
              {available ? null : <span className="gstep__note">{guide.name} isn&apos;t available yet.</span>}
            </p>
          ) : platform === "tiktok" && !connected ? (
            <p className="setup-card__skip member-card__go">
              <A href={setupPath("tiktok")} className="btn btn--primary btn--lg" data-member="tiktok-mac">
                <Icon name="monitor" size={20} />
                Set up on my Mac
              </A>
            </p>
          ) : null}
        </>
      ) : (
        <Skeleton className="setup-card-skel" />
      )}
    </li>
  );
}

export function MemberList() {
  const { data, error, reload } = useSetup();
  const done = data?.platforms.filter((p) => p.account.status === "connected").length ?? 0;
  return (
    <>
      {error && !data ? <ErrorPanel message={error} onRetry={() => void reload()} /> : null}
      {error && !data ? null : (
        <>
          <p className="member-summary" role="status">
            {data ? (done === 0 ? "Connect a place to start posting." : `${done} connected`) : "Checking…"}
          </p>
          <ul className={`setup-cards${data ? " lift-stagger" : ""}`} aria-label="Places to post">
            {SETUP_ORDER.map((p, i) => (
              <MemberCard key={p} platform={p} index={i} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

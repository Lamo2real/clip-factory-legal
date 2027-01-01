// Settings › Posting › Set up posting for a person the owner invited (docs/CONTRACTS.md §110): one glass card per place
// with one big Connect button, and a quiet "Use my own keys" under it (§124). Where one tap is not possible, or they
// chose their own keys, the button is Set up and the card shows the step ring. No Content Rewards. TikTok's main
// button opens the Mac helper. A connected place shows who it is as, and the card opens its page (Disconnect).
import { useSetupSay } from "../../../lib/helperComputer.ts";
import { api } from "../../../api/index.ts";
import { friendlyMessage } from "../../../api/errors.ts";
import type { Platform } from "../../../api/types.ts";
import { Icon } from "../../../components/Icon.tsx";
import { PlatformMark } from "../../../components/PlatformMark.tsx";
import { ProgressRing } from "../../../components/ProgressRing.tsx";
import { useToast } from "../../../components/Toasts.tsx";
import { A, Button, ErrorPanel, Skeleton } from "../../../components/ui.tsx";
import { staggerStyle } from "../../../lib/drawIn.tsx";
import { fullyReady, progressOf, stateLine } from "../../../lib/setupProgress.ts";
import { skippedNote } from "../../../lib/setupTodo.ts";
import { GUIDES, SETUP_ORDER, timeLine } from "../../../setup/index.ts";
import { MEMBER_NEEDS, memberLine } from "./MemberConnect.tsx";
import { setupPath } from "./SetupList.tsx";
import { navigate } from "../../../lib/router.ts";
import { useConnecting } from "./useConnecting.ts";
import { useSetup } from "./useSetup.ts";
import { useSkips } from "./useSkips.ts";
import { BeforeYouStart, needsGuide, useKeysMode } from "./ownKeys.tsx";
import { PressLabel } from "../../../lib/press.tsx";

function MemberCard({ platform, index }: { platform: Platform; index: number }) {
  const { data, put } = useSetup();
  const keys = useKeysMode(put);
  const { skipped, unskip } = useSkips();
  const toast = useToast();
  const say = useSetupSay();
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
  const own = setup?.keysMode === "own";
  const guided = needsGuide(setup);
  const line = own && !connected && setup.account.status === "not_connected" ? stateLine(guide, setup) : memberLine(platform, setup);
  const isSkipped = own && !setup.ready && skipped.includes(platform);
  const inner = (
    <>
      <span className={`setup-card__mark is-${platform}`}>
        <PlatformMark platform={platform} size={28} />
      </span>
      <span className="setup-card__text">
        <span className="setup-card__name">{guide.name}</span>
        <span className="setup-card__state">{platform === "tiktok" ? say(line) : line}</span>
        {connected ? null : <span className="setup-card__time">{guided ? timeLine(guide) : MEMBER_NEEDS[platform]}</span>}
      </span>
    </>
  );
  const oneTap = !connected && !guided;
  const hasRing = own && !connected;
  const toOwn = () => void keys.pick(platform, "own");
  return (
    <li className="setup-card-wrap glass member-card" style={staggerStyle(index)}>
      {data ? (
        <>
          <A href={setupPath(platform)} className={`setup-card${setup?.ready ? " is-ready" : ""}`} data-platform={platform} data-help={`setup-${platform}`}>
            {inner}
            {hasRing ? (
              <ProgressRing value={progressOf(guide, setup).fraction} size={48} stroke={6} label={`${guide.name} progress`}>
                {setup?.ready ? <Icon name="check" size={18} /> : null}
              </ProgressRing>
            ) : connected ? (
              <Icon name="chevronRight" size={20} className="icon setup-card__go" />
            ) : null}
          </A>
          {!connected ? (
            <p className="setup-card__skip member-card__go">
              {platform === "tiktok" ? (
                <A href={setupPath("tiktok")} className="btn btn--primary btn--lg" data-member="tiktok-mac">
                  <Icon name="monitor" size={20} />
                  {say("Set up on my Mac")}
                </A>
              ) : null}
              {guided ? (
                <Button
                  variant={platform === "tiktok" ? "glass" : "primary"}
                  size="lg"
                  loading={keys.busy}
                  onClick={() => (own ? navigate(setupPath(platform)) : toOwn())}
                  data-member="own-setup"
                >
                  {`Set up ${guide.name}`}
                </Button>
              ) : (
                <Button
                  variant={platform === "tiktok" ? "glass" : "primary"}
                  size="lg"
                  icon="link"
                  act="connect"
                  loading={connecting}
                  disabled={!available}
                  onClick={() => void connect()}
                  data-member="connect"
                >
                  <PressLabel state={connecting ? "busy" : "idle"}>{`Connect ${guide.name}`}</PressLabel>
                </Button>
              )}
              {oneTap && setup?.keysMode ? (
                <Button variant="ghost" size="sm" loading={keys.busy} onClick={toOwn} data-member="own-keys">
                  Use my own keys
                </Button>
              ) : null}
              {oneTap && !available ? <span className="gstep__note">{guide.name} isn&apos;t available yet.</span> : null}
            </p>
          ) : null}
          {isSkipped ? (
            <p className="setup-card__skip" data-skipped={platform}>
              <span>{skippedNote(platform, connected)}</span>
              <Button size="sm" variant="glass" act="undo" aria-label={`Un-skip ${guide.name}`} onClick={() => unskip(platform)}>
                Un-skip
              </Button>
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
  const stepsLeft = (data?.platforms ?? []).filter((p) => needsGuide(p) && !fullyReady(p)).map((p) => p.platform);
  return (
    <>
      <BeforeYouStart need={stepsLeft} />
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

// "Get the app" (docs/CONTRACTS.md §12.1): one big button that fits this device, picture steps where a
// download is impossible (iPhone), and nothing at all once the app is installed.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { currentOs, insideApp, isPhone, OS_NAME, planFor, type DeviceOs, type DownloadManifest, type GetAppPlan, type IosWay } from "../lib/device.ts";
import { bytes } from "../lib/format.ts";
import { bannerSnoozed, downloadStarted, loadDownloads, promptInstall, rememberDownloaded, setOnPhone, snoozeBanner, useInstall } from "../lib/pwa.ts";
import { celebrate } from "../lib/celebrate.ts";
import { useLeave } from "../lib/leave.ts";
import { DoneTick } from "./DoneTick.tsx";
import { DrawIcon, Icon, type IconName } from "./Icon.tsx";
import { useToast } from "./Toasts.tsx";
import { useAction, watchResult } from "../lib/motion.ts";
import { ActGlyph, Button, LinkButton } from "./ui.tsx";

function useManifest(): DownloadManifest | null | undefined {
  const [m, setM] = useState<DownloadManifest | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void loadDownloads().then((v) => live && setM(v));
    return () => {
      live = false;
    };
  }, []);
  return m;
}

const PICK: { os: DeviceOs; label: string; icon: IconName }[] = [
  { os: "mac", label: "Mac", icon: "monitor" },
  { os: "windows", label: "Windows", icon: "monitor" },
  { os: "ios", label: "iPhone or iPad", icon: "phone" },
  { os: "android", label: "Android", icon: "phone" },
];

/**
 * The whole "Get the app" panel. Renders nothing when the app is already installed here, unless `installedNote`
 * asks for a friendly "you already have it" line instead (the /get-app page, so it is never a dead end).
 */
export function GetAppPanel({
  headingLevel = 2,
  installedNote = false,
  title,
}: {
  headingLevel?: 1 | 2;
  installedNote?: boolean;
  /** Replaces "Get the app" where the page heading already says it (the Settings branch). */
  title?: ReactNode;
}) {
  const { installed, canPrompt } = useInstall();
  const manifest = useManifest();
  const detected = currentOs();
  const [os, setOs] = useState<DeviceOs>(detected);
  const [started, setStarted] = useState(downloadStarted);
  const toast = useToast();
  const id = useId();
  // §20.11: the newly picked device chip's label bumps (`toggle`); one handle, shown on the chosen chip only.
  const pick = useAction("toggle");
  const H = headingLevel === 1 ? "h1" : "h2";
  // Installed while this panel is open (the browser's real appinstalled event): a win (§79 S5). The badge's tick
  // draws itself and the pixel burst goes off from it; where the panel has no "you have it" note, it then is set down.
  const before = useRef(installed);
  const [won, setWon] = useState(false);
  const badge = useRef<HTMLSpanElement>(null);
  const { leave, leavingClass } = useLeave<"panel">();
  useEffect(() => {
    if (installed && !before.current) setWon(true);
    before.current = installed;
  }, [installed]);
  useEffect(() => {
    if (!won) return;
    celebrate(badge.current, { size: "medium", tap: false });
    if (installedNote) return;
    const t = setTimeout(() => leave("panel", "yes", () => setWon(false)), WON_REST_MS);
    return () => clearTimeout(t);
  }, [won, installedNote, leave]);

  // A phone's browser with the app on its Home Screen: this page is not the app, so it says where the app is (§127).
  const byHand = installed && isPhone(detected) && !insideApp();
  if (installed) {
    if (!installedNote && !won) return null;
    return (
      <section className={`getapp glass${leavingClass("panel")}`} aria-labelledby={`${id}-t`} id="get-app">
        <span className="getapp__badge" aria-hidden="true" ref={badge}>
          {won ? <DoneTick size={28} /> : <DrawIcon name="checkCircle" size={28} />}
        </span>
        <H className="getapp__title" id={`${id}-t`}>
          You have the <em>app</em>
        </H>
        <p className="getapp__lede">
          {byHand ? "Open Clip Factory from your Home Screen. You can close this page." : "Clip Factory is already installed here. Updates arrive by themselves."}
        </p>
        <div className="getapp__actions">
          <LinkButton href="/" variant="primary" size="lg" icon="home">
            Go home
          </LinkButton>
          {byHand ? (
            <button type="button" className="text-link getapp__alt" onClick={() => setOnPhone(false)}>
              Not on this phone? Show the steps
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  // When the owner picks another device, show that device's way even though this browser cannot prompt for it.
  const plan = planFor(os, manifest ?? null, canPrompt && os === detected, os === detected ? ua : "");
  const guess = os === detected && detected !== "unknown";

  // Returns the prompt's promise so a failing prompt plays the button's failure motion (§20.5). Dismissing is not a failure.
  async function install() {
    if (await promptInstall()) toast.success("Installed. Find Clip Factory with your other apps.");
  }

  return (
    <section className="getapp glass" aria-labelledby={`${id}-t`} id="get-app">
      <div className="getapp__head">
        <span className="getapp__badge" aria-hidden="true">
          {/* The device glyph draws itself in once (the panel itself stays still: a page change is still, §20.16). */}
          <DrawIcon name="download" size={28} />
        </span>
        <div className="getapp__text">
          <H className="getapp__title" id={`${id}-t`}>
            {title ?? (
              <>
                Get the <em>app</em>
              </>
            )}
          </H>
          <p className="getapp__lede">
            {guess ? `Looks like you are on ${articleFor(os)}${OS_NAME[os]}. ` : ""}
            {plan.kind === "ios-steps" || plan.kind === "android-steps"
              ? "Do these steps once. Then it opens like any other app."
              : "It opens like any other app."}
          </p>
        </div>
      </div>

      {manifest === undefined && (os === "mac" || os === "windows" || os === "linux") ? (
        <div className="getapp__actions">
          <Button variant="primary" size="lg" loading block>
            Checking downloads
          </Button>
        </div>
      ) : (
        <PlanView plan={plan} started={started} onStart={() => setStarted(true)} onInstall={install} canPrompt={canPrompt && os === detected} />
      )}

      {isPhone(detected) && os === detected ? (
        <div className="getapp__actions">
          <Button size="lg" icon="check" onClick={() => setOnPhone(true)}>
            It's on my phone
          </Button>
        </div>
      ) : null}

      <div className="getapp__other">
        <span className="getapp__other-label" id={`${id}-pick`}>
          {guess ? "Not right? Pick your device:" : "Pick your device:"}
        </span>
        <div className="getapp__chips" role="group" aria-labelledby={`${id}-pick`} data-help-dodge="">
          {PICK.map((p) => (
            <button
              key={p.os}
              type="button"
              className={`chip getapp__chip${os === p.os ? " is-on" : ""}`}
              aria-pressed={os === p.os}
              data-act="toggle"
              onClick={() => {
                setOs(p.os);
                setStarted(false);
                pick.play();
              }}
            >
              <Icon name={p.icon} size={18} />
              {os === p.os ? (
                <span className={`act act--toggle act--text is-${pick.phase}`}>
                  <span className="act__item" key={pick.shot}>
                    {p.label}
                  </span>
                </span>
              ) : (
                <span>{p.label}</span>
              )}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

/** How long the "you have it" panel stays after the win before it is set down (--t-celebrate). */
const WON_REST_MS = 1400;

function articleFor(os: DeviceOs) {
  return os === "ios" ? "an " : os === "mac" || os === "chromeos" ? "a " : "";
}

function PlanView({
  plan,
  started,
  onStart,
  onInstall,
  canPrompt,
}: {
  plan: GetAppPlan;
  started: boolean;
  onStart: () => void;
  onInstall: () => Promise<void>;
  canPrompt: boolean;
}) {
  // §20.11: the download link and "install from this browser" both play `download`. Hooks stay above the switch.
  const fetchIt = useAction("download");
  const alt = useAction("download");
  switch (plan.kind) {
    case "download":
      return (
        <div className="getapp__plan">
          <div className="getapp__actions">
            <a
              className="btn btn--primary btn--lg getapp__download"
              href={plan.file.path}
              download
              data-act="download"
              onClick={() => {
                rememberDownloaded();
                onStart();
                fetchIt.play();
              }}
            >
              <ActGlyph act={fetchIt}>
                <Icon name="download" size={20} />
              </ActGlyph>
              <span className="btn__label">{plan.label}</span>
            </a>
            {canPrompt ? (
              <button
                type="button"
                className="text-link getapp__alt"
                data-act="download"
                onClick={() => {
                  const result = onInstall();
                  alt.play();
                  watchResult(result, () => alt.fail());
                }}
              >
                <ActGlyph act={alt}>
                  <Icon name="download" size={16} />
                </ActGlyph>
                <span>or install from this browser</span>
              </button>
            ) : null}
          </div>
          <p className="getapp__meta">
            {plan.os === "mac" ? "The Mac app" : plan.os === "windows" ? "The Windows app" : "The Linux app (AppImage)"}
            {plan.file.size ? ` · ${bytes(plan.file.size)}` : ""}
          </p>
          {plan.firstOpenHint ? (
            <p className={`getapp__hint${started ? " is-now" : ""}`} role={started ? "status" : undefined}>
              <Icon name="info" size={18} />
              <span>
                {started ? "Downloading. Open the file when it finishes. " : "First time only: "}
                {plan.firstOpenHint}
              </span>
            </p>
          ) : started ? (
            <p className="getapp__hint is-now" role="status">
              <Icon name="info" size={18} />
              <span>Downloading. Open the file when it finishes.</span>
            </p>
          ) : null}
        </div>
      );
    case "prompt":
      return (
        <div className="getapp__actions">
          <Button variant="primary" size="lg" icon="download" act="download" onClick={onInstall}>
            Install app
          </Button>
        </div>
      );
    case "ios-steps":
      return (
        <div className="getapp__plan">
          {plan.way === "elsewhere" ? (
            <>
              <p className="getapp__safari">
                <Icon name="compass" size={22} />
                <span>
                  <strong>Open this page in Safari first.</strong> Copy the link, then paste it in Safari.
                </span>
              </p>
              <CopyLink />
            </>
          ) : null}
          <IosSteps way={plan.way} />
        </div>
      );
    case "android-steps":
      return (
        <Steps
          list={[
            plan.samsung
              ? { title: "Tap the menu", art: <MenuLinesArt />, say: "The three lines at the bottom right." }
              : { title: "Tap the menu", art: <MenuDotsArt />, say: "The three dots at the top right." },
            plan.samsung
              ? { title: "Tap Add page to", art: <MenuArt icon="plus" label="Add page to" />, say: "Then tap Home screen." }
              : { title: "Tap Install", art: <MenuArt icon="download" label="Install" />, say: "It can also say Install app, Install and create shortcut, or Add to Home screen." },
            { title: plan.samsung ? "Tap Add" : "Tap Install again", art: <AddArt label={plan.samsung ? "Add" : "Install"} />, say: "Your phone asks if you are sure. Say yes." },
            { title: "Open Clip Factory", art: <AppArt />, say: "It is with your other apps now." },
          ]}
        />
      );
    case "browser-steps":
      return (
        <ol className="steps steps--two">
          <Step n={1} title="Find the install button" art={<MenuArt icon="download" label="Install Clip Factory" />}>
            It is at the right end of the address bar, or in the browser menu.
          </Step>
          <Step n={2} title="Tap Install" art={<AddArt label="Install" />}>
            Clip Factory opens in its own window.
          </Step>
        </ol>
      );
  }
}

interface PhoneStep {
  title: string;
  art: ReactNode;
  say: string;
}

function Steps({ list }: { list: PhoneStep[] }) {
  return (
    <ol className="steps">
      {list.map((step, i) => (
        <Step key={step.title} n={i + 1} title={step.title} art={step.art}>
          {step.say}
        </Step>
      ))}
    </ol>
  );
}

/**
 * The taps on an iPhone or iPad, as this browser shows them (§127). The lines, View More and the switch were tapped
 * through on iOS 27.2.
 */
function IosSteps({ way }: { way: IosWay }) {
  const behindMenu = way === "safari-lines" || way === "safari-dots";
  const share: Record<IosWay, string> = {
    "safari-lines": "The first line in the menu.",
    "safari-dots": "The square with an arrow pointing up.",
    "safari-share": "The square with an arrow pointing up. On an iPhone it is at the bottom, on an iPad at the top.",
    chrome: "The square with an arrow pointing up, at the right of the address.",
    elsewhere: "The square with an arrow pointing up. No Share? Tap the button beside the address first.",
  };
  const list: PhoneStep[] = [
    { title: "Tap Share", art: behindMenu ? <MenuArt icon="shareIos" label="Share" /> : <ShareArt />, say: share[way] },
    {
      title: "Tap Add to Home Screen",
      art: <MenuArt icon="plusSquare" label="Add to Home Screen" />,
      say: way === "safari-lines" ? "Scroll down a little to find it." : "Scroll down to find it. Not there? Tap View More.",
    },
    { title: "Tap Add", art: <AddArt />, say: way === "chrome" ? "At the top right." : "At the top right. Leave Open as Web App on." },
    { title: "Open Clip Factory", art: <AppArt />, say: "It is on your Home Screen now. Sign in there one time." },
  ];
  if (way === "safari-lines") {
    list.splice(1, 0, { title: "Tap View More", art: <MenuArt icon="chevronDown" label="View More" />, say: "The arrow pointing down, at the right." });
    list.unshift({ title: "Tap the lines", art: <PageMenuArt side="left" />, say: "At the left of the address, at the bottom." });
  }
  if (way === "safari-dots") {
    list.unshift({ title: "Tap the three dots", art: <PageMenuArt side="right" />, say: "At the right of the address. See Share already? Go to step 2." });
  }
  return <Steps list={list} />;
}

function CopyLink() {
  const toast = useToast();
  const [done, setDone] = useState(false);
  return (
    <div className="getapp__actions">
      <Button
        variant="primary"
        size="lg"
        icon={done ? "check" : "link"}
        act="copy"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(location.origin + "/get-app");
            setDone(true);
            return true;
          } catch {
            toast.info("Copy the address at the top of the screen instead.");
            // §20.5: false plays the copy's failure (shake + deny), never the "Link copied" success.
            return false;
          }
        }}
      >
        {done ? "Link copied" : "Copy the link"}
      </Button>
    </div>
  );
}

/**
 * Marks a step .is-seen while it is in view: its "tap here" glow breathes three times (system.css), then rests, and
 * plays again the next time the step comes into view. Calm motion: the CSS plays nothing.
 */
function useSeen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) el.classList.toggle("is-seen", e.isIntersecting);
    }, { threshold: 0.6 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
}

function Step({ n, title, art, children }: { n: number; title: string; art: ReactNode; children: ReactNode }) {
  const seen = useSeen<HTMLLIElement>();
  return (
    <li className="step" ref={seen}>
      <span className="step__art" aria-hidden="true">
        {art}
        <span className="step__n">{n}</span>
      </span>
      <span className="step__text">
        <strong className="step__title">{title}</strong>
        <span className="step__desc">{children}</span>
      </span>
    </li>
  );
}

/** A tiny Safari toolbar with the real Share icon, highlighted. */
function ShareArt() {
  return (
    <span className="art art--bar">
      <Icon name="chevronLeft" size={16} />
      <Icon name="chevronRight" size={16} />
      <span className="art__hit">
        <Icon name="shareIos" size={22} />
      </span>
      <Icon name="library" size={16} />
    </span>
  );
}

function MenuArt({ icon, label }: { icon: IconName; label: string }) {
  return (
    <span className="art art--menu">
      <span className="art__row art__row--dim" />
      <span className="art__row art__hit">
        <span className="art__label">{label}</span>
        <Icon name={icon} size={18} />
      </span>
      <span className="art__row art__row--dim" />
    </span>
  );
}

function MenuDotsArt() {
  return (
    <span className="art art--bar art--end">
      <span className="art__url" />
      <span className="art__hit">
        <Icon name="dotsVertical" size={22} strokeWidth={3} />
      </span>
    </span>
  );
}

/** Safari on a new iPhone: the address, with the menu button at its left (27) or right (26). */
function PageMenuArt({ side }: { side: "left" | "right" }) {
  const hit = (
    <span className="art__hit">
      <Icon name={side === "left" ? "menu" : "more"} size={22} />
    </span>
  );
  return (
    <span className="art art--bar">
      {side === "left" ? hit : null}
      <span className="art__url" />
      {side === "right" ? hit : null}
    </span>
  );
}

function MenuLinesArt() {
  return (
    <span className="art art--bar art--end">
      <span className="art__url" />
      <span className="art__hit">
        <Icon name="menu" size={22} />
      </span>
    </span>
  );
}

/** The app's own picture, as it sits among the phone's apps. */
function AppArt() {
  return (
    <span className="art art--add">
      <span className="art__icon art__hit">
        <img src="/icons/apple-touch-icon.png" alt="" width={44} height={44} />
      </span>
      <span className="art__name">Clip Factory</span>
    </span>
  );
}

function AddArt({ label = "Add" }: { label?: string }) {
  return (
    <span className="art art--add">
      <span className="art__icon">
        <img src="/icons/apple-touch-icon.png" alt="" width={44} height={44} />
      </span>
      <span className="art__pill">{label}</span>
    </span>
  );
}

/**
 * Phones only, on Home, until the app is on the phone or "Not now" (30 days): one line and a button to the steps.
 * Looking at the steps does not put it away: it goes when the app is there (§127).
 */
export function GetAppBanner() {
  const { installed } = useInstall();
  const [hidden, setHidden] = useState(() => bannerSnoozed());
  // Not now sets the banner down (§79: an 8 px drop and a fade), then it goes. Calm motion: it goes at once.
  const { leave, leavingClass } = useLeave<"banner">();
  if (installed || hidden) return null;
  return (
    <aside className={`getapp-banner glass${leavingClass("banner")}`} aria-label="Get the app">
      <span className="getapp-banner__icon" aria-hidden="true">
        <DrawIcon name="phone" size={22} />
      </span>
      <p className="getapp-banner__text">
        <strong>Get the app.</strong> Open Clip Factory from your home screen.
      </p>
      <div className="getapp-banner__actions">
        <LinkButton
          href="/get-app"
          size="sm"
          variant="action"
          icon="download"
        >
          Show me
        </LinkButton>
        <Button
          size="sm"
          variant="ghost"
          icon="x"
          onClick={() => {
            snoozeBanner();
            leave("banner", "yes", () => setHidden(true));
          }}
        >
          Not now
        </Button>
      </div>
    </aside>
  );
}

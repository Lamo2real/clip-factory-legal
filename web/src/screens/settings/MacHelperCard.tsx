// "TikTok posts from your Mac" (docs/CONTRACTS.md §110): what a person the owner invited does to post on TikTok. A
// download, three steps, one folded help for the computer's own file check (a Mac's or a Windows PC's, by the device in
// hand), and a kind "needs a Mac or a Windows PC" where it cannot work.
// Shown in Settings › Posting › TikTok on your Mac and on TikTok's connect page.
import type { ReactNode } from "react";
import { Icon } from "../../components/Icon.tsx";
import { currentOs } from "../../lib/device.ts";
import {
  AWAKE_LINE,
  AWAKE_TITLE,
  canRunHelper,
  GATEKEEPER_STEPS,
  GATEKEEPER_TITLE,
  HELPER_DONE,
  HELPER_LINE,
  HELPER_MAC_ONLY,
  HELPER_MAC_ONLY_SHORT,
  HELPER_STEPS,
  HELPER_TERMINAL_LINE,
  HELPER_TITLE,
  HELPER_WINDOWS_DONE,
  HELPER_WINDOWS_LINE,
  HELPER_WINDOWS_STEPS,
  HELPER_WINDOWS_TITLE,
  HELPER_WINDOWS_ZIP_PATH,
  HELPER_ZIP_PATH,
  SMARTSCREEN_STEPS,
  SMARTSCREEN_TITLE,
} from "../../lib/tiktokHelperDownload.ts";
import { CopyChip } from "./setup/bits.tsx";

function Steps({ steps }: { steps: readonly { title: string; line: string }[] }) {
  return (
    <ol className="mac-helper__steps">
      {steps.map((step, i) => (
        <li key={step.title} className="mac-helper__step">
          <span className="mac-helper__n" aria-hidden="true">
            {i + 1}
          </span>
          <span className="mac-helper__text">
            <strong>{step.title}</strong>
            <span>{step.line}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A plain link, not the app's own (A would open it as a page): the browser saves the file. */
function Download({ href, label }: { href: string; label: string }) {
  return (
    <div className="mac-helper__go">
      <a className="btn btn--primary btn--lg" href={href} download data-mac="download">
        <Icon name="arrowDown" size={20} />
        {label}
      </a>
    </div>
  );
}

function Fold({ name, title, children }: { name: string; title: string; children: ReactNode }) {
  return (
    <details className="cr-fold" data-mac={name}>
      <summary className="cr-fold__q">
        <Icon name="info" size={18} />
        <span>{title}</span>
        <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
      </summary>
      <div className="cr-fold__body">{children}</div>
    </details>
  );
}

export function MacHelperCard({ status }: { status?: string | null }) {
  const os = currentOs();
  const windows = os === "windows";
  return (
    <section className="mac-helper glass" data-help="mac-helper" aria-labelledby="mac-helper-title">
      <h2 className="mac-helper__title" id="mac-helper-title">
        {windows ? HELPER_WINDOWS_TITLE : HELPER_TITLE}
      </h2>
      <p className="mac-helper__line">{windows ? HELPER_WINDOWS_LINE : HELPER_LINE}</p>
      {status ? (
        <p className="mac-helper__status" role="status" data-mac="helper-status">
          {status}
        </p>
      ) : null}
      {windows ? (
        <>
          <Steps steps={HELPER_WINDOWS_STEPS} />
          <Download href={HELPER_WINDOWS_ZIP_PATH} label="Download for Windows" />
          <p className="mac-helper__done">{HELPER_WINDOWS_DONE}</p>
          <Fold name="smartscreen" title={SMARTSCREEN_TITLE}>
            <ol className="mac-helper__help">
              {SMARTSCREEN_STEPS.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
          </Fold>
          <Fold name="awake" title={AWAKE_TITLE}>
            <p className="mac-helper__line">{AWAKE_LINE}</p>
          </Fold>
        </>
      ) : canRunHelper(os) ? (
        <>
          <Steps steps={HELPER_STEPS} />
          <Download href={HELPER_ZIP_PATH} label="Download for Mac" />
          <p className="mac-helper__done">{HELPER_DONE}</p>
          <Fold name="gatekeeper" title={GATEKEEPER_TITLE}>
            <ol className="mac-helper__help">
              {GATEKEEPER_STEPS.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            <CopyChip label="Terminal line" value={HELPER_TERMINAL_LINE} quiet />
          </Fold>
          <p className="mac-helper__only">{HELPER_MAC_ONLY_SHORT}</p>
        </>
      ) : (
        <p className="mac-helper__only is-sorry" role="status" data-mac="mac-only">
          <Icon name="monitor" size={18} />
          <span>{HELPER_MAC_ONLY}</span>
        </p>
      )}
    </section>
  );
}

// "TikTok posts from your Mac" (docs/CONTRACTS.md §110): what a person the owner invited does to post on TikTok. A
// download, three steps, one folded help for the Mac's own file check, and a kind "Mac only" where it cannot work.
// Shown in Settings › Posting › TikTok on your Mac and on TikTok's connect page.
import { Icon } from "../../components/Icon.tsx";
import { currentOs } from "../../lib/device.ts";
import {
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
  HELPER_ZIP_PATH,
} from "../../lib/tiktokHelperDownload.ts";
import { CopyChip } from "./setup/bits.tsx";

export function MacHelperCard({ status }: { status?: string | null }) {
  const mac = canRunHelper(currentOs());
  return (
    <section className="mac-helper glass" data-help="mac-helper" aria-labelledby="mac-helper-title">
      <h2 className="mac-helper__title" id="mac-helper-title">
        {HELPER_TITLE}
      </h2>
      <p className="mac-helper__line">{HELPER_LINE}</p>
      {status ? (
        <p className="mac-helper__status" role="status" data-mac="helper-status">
          {status}
        </p>
      ) : null}
      {mac ? (
        <>
          <ol className="mac-helper__steps">
            {HELPER_STEPS.map((step, i) => (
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
          <div className="mac-helper__go">
            {/* A plain link, not the app's own (A would open it as a page): the browser saves the file. */}
            <a className="btn btn--primary btn--lg" href={HELPER_ZIP_PATH} download data-mac="download">
              <Icon name="arrowDown" size={20} />
              Download for Mac
            </a>
          </div>
          <p className="mac-helper__done">{HELPER_DONE}</p>
          <details className="cr-fold" data-mac="gatekeeper">
            <summary className="cr-fold__q">
              <Icon name="info" size={18} />
              <span>{GATEKEEPER_TITLE}</span>
              <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
            </summary>
            <div className="cr-fold__body">
              <ol className="mac-helper__help">
                {GATEKEEPER_STEPS.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ol>
              <CopyChip label="Terminal line" value={HELPER_TERMINAL_LINE} quiet />
            </div>
          </details>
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

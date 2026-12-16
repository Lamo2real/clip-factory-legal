// The slate (CONTRACTS §100.2), the signature: wherever there are real steps (the pipeline, setup, a production)
// the step dots sit over a big mono step number, like a clapper slate's take number. Full form, top to bottom: the
// dots, 36/40, the number "03" with "/05", 20/24, the icon tile, 16/20, the title, 8, the caption. The compact row
// form (Working now, the job list): the dots and 03/05 on one line, then the title and a one-word status.
// The number is bone unless the slate is the screen's one accent thing (`accent`, no main button showing); even then it
// is vermilion only over the app's own stage (large text, 3.68:1 measured), and bone over a picture or a window,
// where the current dot carries the accent (reel.css, test/glassInk.test.ts).
import type { ReactNode } from "react";
import { IconTile } from "./IconTile.tsx";
import { StepDots, stepPair } from "./StepDots.tsx";

export interface SlateHeaderProps {
  step: number;
  total: number;
  /** The current step's name, for the dots' label. */
  stepName?: string;
  title: ReactNode;
  caption?: ReactNode;
  /** The icon in the tile (full form only). */
  icon?: ReactNode;
  /** One-word status (compact form). */
  status?: ReactNode;
  failed?: boolean;
  compact?: boolean;
  /** Centred: only in a hero or an empty state. */
  centred?: boolean;
  /** Build in with the slate timing (dots and number, tile +120, title +200, caption +260 ms). */
  build?: boolean;
  /** The number in vermilion: only when the slate is the screen's one accent thing, with no main button showing
   *  (ADR-166). Otherwise it is bone and the current dot carries the accent. */
  accent?: boolean;
  /** The heading level of the title (full form). */
  level?: 2 | 3;
  className?: string;
}

export function SlateHeader({ step, total, stepName, title, caption, icon, status, failed, compact = false, centred = false, build = false, accent = false, level = 3, className }: SlateHeaderProps) {
  const pair = stepPair(step, total);
  const cls = `slate${compact ? " slate--row" : ""}${centred ? " slate--centred" : ""}${build ? " slate--build" : ""}${accent ? " slate--accent" : ""}${className ? ` ${className}` : ""}`;
  if (compact)
    return (
      <div className={cls}>
        <div className="slate__line">
          <StepDots total={total} step={step} name={stepName} failed={failed} />
          <span className="slate__pair" aria-hidden="true">
            {pair}
          </span>
        </div>
        <div className="slate__line">
          <span className="slate__title">{title}</span>
          {status ? <span className="slate__status">{status}</span> : null}
        </div>
      </div>
    );
  const H = level === 2 ? "h2" : "h3";
  const [now, of] = pair.split("/");
  return (
    <div className={cls}>
      <StepDots total={total} step={step} name={stepName} failed={failed} />
      <div className="slate__head">
        <span className="slate__num" aria-hidden="true">
          {now}
          <span className="slate__of">/{of}</span>
        </span>
        {icon ? (
          <IconTile size={44} className="slate__tile">
            {icon}
          </IconTile>
        ) : null}
      </div>
      <H className="slate__heading">{title}</H>
      {caption ? <p className="slate__caption">{caption}</p> : null}
    </div>
  );
}

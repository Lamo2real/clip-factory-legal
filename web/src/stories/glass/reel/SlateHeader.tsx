// The slate (CONTRACTS §101 S3), the reel look's signature: for anything with steps (Setup, a video being made). The
// step dots, then the big step number in Clips Funded's accent, the icon tile, the title and one short caption. Left
// aligned, centred only in a hero or an empty state. The row form is the dots and 03/05 on one line, then the title.
// The number is decoration for sight: the dots' label reads the step, so the number itself is hidden from readers.
import type { ReactNode } from "react";
import { cx } from "../cx.ts";
import { IconTile } from "./IconTile.tsx";
import { StepDots } from "./StepDots.tsx";

/** 3 → "03": every step number has two figures. */
export const two = (n: number): string => String(Math.max(0, Math.round(n))).padStart(2, "0");

export interface SlateHeaderProps {
  steps: number;
  /** the current step, from 1 */
  at: number;
  /** the current step's name: the title */
  title: ReactNode;
  /** the step's name as plain words for the dots' label (defaults to the title when that is a string) */
  stepName?: string;
  /** what the steps are of ("Setup"), read with the dots */
  of?: string;
  /** one short mono caption, at most 6 words ("Clips Funded's own account") */
  caption?: ReactNode;
  /** the step's icon (an svg) */
  icon?: ReactNode;
  failed?: boolean;
  /** the title's heading level (2 by default) */
  level?: 2 | 3;
  /** the compact row form */
  row?: boolean;
  /** the row form's one status word ("Working") */
  status?: ReactNode;
  centre?: boolean;
  /** builds in (dots and number at once, the tile, the title, the caption): only when it first arrives */
  build?: boolean;
  className?: string;
}

export function SlateHeader({ steps, at, title, stepName, of, caption, icon, failed, level = 2, row, status, centre, build, className }: SlateHeaderProps) {
  const name = stepName ?? (typeof title === "string" ? title : "");
  const H = level === 3 ? "h3" : "h2";
  const shown = Math.min(at, steps);
  if (row)
    return (
      <div className={cx("st-reel-slate", "st-reel-slate--row", className)}>
        <span className="st-reel-slate__line">
          <StepDots steps={steps} at={at} label={name} of={of} failed={failed} small />
          <span className="st-reel-slate__step" aria-hidden="true">
            {two(shown)}/{two(steps)}
          </span>
        </span>
        <H className="st-reel-slate__title">{title}</H>
        {status ? <span className="st-reel-cap">{status}</span> : null}
      </div>
    );
  return (
    <div className={cx("st-reel-slate", centre && "st-reel-slate--center", build && "st-reel-slate--build", className)}>
      <StepDots steps={steps} at={at} label={name} of={of} failed={failed} />
      <div className="st-reel-slate__body">
        <span className="st-reel-slate__num" aria-hidden="true">
          {two(shown)}
          <span className="st-reel-slate__of">/{two(steps)}</span>
        </span>
        <div className="st-reel-slate__id">
          {icon ? (
            <IconTile size={44} pop={build}>
              {icon}
            </IconTile>
          ) : null}
          <div className="st-reel-slate__txt">
            <H className={cx("st-reel-slate__title", build && "st-reel-arrive")}>{title}</H>
            {caption ? <span className={cx("st-reel-cap", build && "st-reel-arrive")}>{caption}</span> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

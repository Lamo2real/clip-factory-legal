// The light look's shared parts (CONTRACTS §115): the building blocks new and restyled screens use, so every page has
// the same white card, the same row, the same radio list and the same chips as the owner's recording. Styles are
// the `kit-*` block of styles/light.css. Buttons and the page's title row are the app's own (ui.tsx), re-exported here
// so a screen imports its parts from one place: <Button variant="primary"> is the black pill (50 px, one per card),
// "glass" the white outline pill, `disabled` the flat grey one (aria-disabled, so it stays focusable and explains itself).

import { useId, useRef, type ButtonHTMLAttributes, type ElementType, type HTMLAttributes, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon.tsx";
import { Skeleton } from "./ui.tsx";

export { Button, PageHeader } from "./ui.tsx";

/** A white card: 24 px corner, a hairline edge and a very soft shadow. `flush`: no padding (a list inside it brings its own). */
export function Card({
  as: Tag = "section",
  flush = false,
  className = "",
  children,
  ...rest
}: { as?: ElementType; flush?: boolean; className?: string; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return (
    <Tag className={`kit-card${flush ? " kit-card--flush" : ""} ${className}`.trim()} {...rest}>
      {children}
    </Tag>
  );
}

/** A section's heading (22 px, medium) with its one or two grey lines under it, and an optional action at the right. */
export function SectionHeader({
  title,
  hint,
  action,
  level = 2,
}: {
  title: ReactNode;
  /** One or two short lines of grey helper text. */
  hint?: ReactNode;
  action?: ReactNode;
  level?: 2 | 3;
}) {
  const H = `h${level}` as "h2" | "h3";
  return (
    <header className="kit-section">
      <div className="kit-section__text">
        <H className="kit-section__title">{title}</H>
        {hint ? <p className="kit-section__hint">{hint}</p> : null}
      </div>
      {action ? <div className="kit-section__action">{action}</div> : null}
    </header>
  );
}

/** A small pill: "Default" is `accent`; `ok` and `bad` carry a 7 px dot. */
export function Chip({ tone = "neutral", children }: { tone?: "neutral" | "accent" | "ok" | "bad"; children: ReactNode }) {
  return (
    <span className={`kit-chip kit-chip--${tone}`}>
      {tone === "ok" || tone === "bad" ? <span className="kit-chip__dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

type RowBase = {
  title: ReactNode;
  /** Grey words beside the title (a vendor, a count). */
  meta?: ReactNode;
  /** One short grey line under the title. */
  desc?: ReactNode;
  icon?: IconName;
  /** Something at the right end: a Chip, a count, a chevron. */
  trailing?: ReactNode;
  selected?: boolean;
  className?: string;
};

/**
 * One row of a card's list: an optional 24 px outline icon, a 16 px title (semibold) with grey meta, a grey line, and
 * what sits at the right. A link when it has `href`, a button when it has `onClick`, else plain. Rows share a card and
 * are told apart by a 1 px divider (the card draws it: `Card flush` then `<ul className="kit-list">`).
 */
export function ListRow({ href, onClick, ...p }: RowBase & { href?: string; onClick?: () => void }) {
  const body = (
    <>
      {p.icon ? <Icon name={p.icon} size={24} className="icon kit-row__icon" /> : null}
      <span className="kit-row__text">
        <span className="kit-row__title">
          {p.title}
          {p.meta ? <span className="kit-row__meta">{p.meta}</span> : null}
        </span>
        {p.desc ? <span className="kit-row__desc">{p.desc}</span> : null}
      </span>
      {p.trailing ? <span className="kit-row__trail">{p.trailing}</span> : null}
    </>
  );
  const cls = `kit-row${p.selected ? " is-selected" : ""} ${p.className ?? ""}`.trim();
  if (href) {
    return (
      <a className={cls} href={href} aria-current={p.selected ? "true" : undefined}>
        {body}
      </a>
    );
  }
  if (onClick) {
    return (
      <button type="button" className={cls} onClick={onClick} aria-pressed={p.selected ?? undefined}>
        {body}
      </button>
    );
  }
  return <div className={cls}>{body}</div>;
}

/** The list that holds rows inside a flush Card: dividers between rows, the first and last rows round with the card. */
export function RowList({ children, ...rest }: { children: ReactNode } & HTMLAttributes<HTMLUListElement>) {
  return (
    <ul className="kit-list" {...rest}>
      {children}
    </ul>
  );
}

export interface RadioOption<T extends string> {
  value: T;
  title: ReactNode;
  /** Grey words beside the title ("OpenAI"). */
  vendor?: ReactNode;
  desc?: ReactNode;
  /** "Default" and the like: a small blue chip at the title's end. */
  chip?: ReactNode;
}

/**
 * Pick one: a single white card, one row per choice, 1 px dividers, the chosen row tinted pale blue with a blue ring
 * and a white dot (the owner's recording, Settings). A real radio group: arrow keys move and choose, Space and Enter
 * choose, only the chosen row is in the tab order.
 */
export function RadioList<T extends string>({
  value,
  onChange,
  options,
  label,
  className = "",
}: {
  value: T;
  onChange: (v: T) => void;
  options: RadioOption<T>[];
  /** Said by a screen reader as the group's name. */
  label: string;
  className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const move = (i: number, e: KeyboardEvent) => {
    const dir = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const n = (i + dir + options.length) % options.length;
    refs.current[n]?.focus();
    onChange(options[n]!.value);
  };
  return (
    <div className={`kit-card kit-card--flush kit-radios ${className}`.trim()} role="radiogroup" aria-label={label}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={`${id}-${i}`}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on || (!options.some((x) => x.value === value) && i === 0) ? 0 : -1}
            className={`kit-radio${on ? " is-on" : ""}`}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => move(i, e)}
          >
            <span className="kit-radio__ring" aria-hidden="true" />
            <span className="kit-row__text">
              <span className="kit-row__title">
                {o.title}
                {o.vendor ? <span className="kit-row__meta">{o.vendor}</span> : null}
                {o.chip ? <Chip tone="accent">{o.chip}</Chip> : null}
              </span>
              {o.desc ? <span className="kit-row__desc">{o.desc}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A labelled one-line field: 16 px medium label, 12 px gap, a 46 px fully rounded input, an optional grey hint. */
export function TextField({
  label,
  hint,
  className = "",
  ...input
}: { label: string; hint?: ReactNode; className?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "className">) {
  const id = useId();
  return (
    <div className={`field ${className}`.trim()}>
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <input id={id} className="input" {...input} />
      {hint ? <p className="field__hint">{hint}</p> : null}
    </div>
  );
}

/** An icon-only round button on the page (a close, a more): 40 px white glass, named for screen readers. */
export function RoundButton({ icon, label, ...rest }: { icon: IconName; label: string } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label">) {
  return (
    <button type="button" className="icon-btn kit-round" aria-label={label} data-press="" {...rest}>
      <Icon name={icon} size={20} />
    </button>
  );
}

/** What a page shows while its data is on its way: the page's own cards, empty (white, soft, no bars, no shimmer). */
export function SkeletonCards({ count = 3, height = 100 }: { count?: number; height?: number }) {
  return (
    <div className="kit-skeletons" aria-busy="true">
      <span className="sr-only" role="status">
        Loading
      </span>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="kit-skeleton" style={{ height }} />
      ))}
    </div>
  );
}

// The build-in (CONTRACTS §101 S8): the list's cards arrive one after another (60 ms apart, or 120 for up to four
// hero items, or all at once for a recap), and the 8th and every one after it arrive together, so no list takes more
// than about half a second. It plays only when data arrives: the list's first load (when its owner says so with
// `play`), then each new item alone. Never on a page change, a tab switch, a filter or a sort, and a render with the
// same items does nothing. Calm motion: everything is there at once (the durations are 0).
import { Children, cloneElement, isValidElement, useRef, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { cx } from "../cx.ts";

/** Items after this many arrive with the last of them. */
export const BUILD_CAP = 8;

export interface BuildInProps {
  /** keyed elements: the cards */
  children: ReactNode;
  /** the first load is data arriving (false when the list was already known, e.g. back on a page) */
  play?: boolean;
  /** list (60 ms), hero (120 ms, up to four items) or recap (all at once) */
  pace?: "list" | "hero" | "recap";
  /** the wrapper element (a ul for a list of li) */
  as?: "div" | "ul" | "ol";
  className?: string;
}

type WithClass = ReactElement<{ className?: string; style?: CSSProperties }>;

export function BuildIn({ children, play = true, pace = "list", as: Tag = "div", className }: BuildInProps) {
  // What each item did when it came: its place in the wave (kept, so a later render never replays or cuts it).
  const memo = useRef<{ known: Set<string>; arrived: Map<string, number> } | null>(null);
  const first = memo.current === null;
  const m = (memo.current ??= { known: new Set(), arrived: new Map() });
  const items = Children.toArray(children).filter(isValidElement) as WithClass[];
  let fresh = 0;
  const out = items.map((child, i) => {
    const key = String(child.key ?? i);
    if (!m.arrived.has(key) && (first ? play : !m.known.has(key))) m.arrived.set(key, first ? Math.min(i, BUILD_CAP - 1) : Math.min(fresh++, BUILD_CAP - 1));
    m.known.add(key);
    const at = m.arrived.get(key);
    if (at === undefined) return child;
    const style = { ...child.props.style, "--i": String(at) } as CSSProperties;
    return cloneElement(child, { className: cx(child.props.className, "st-reel-arrive"), style });
  });
  const stagger = pace === "hero" ? "var(--st-stagger-hero)" : pace === "recap" ? "0ms" : undefined;
  return (
    <Tag className={cx("st-reel-build", className)} style={stagger ? ({ "--st-stagger": stagger } as CSSProperties) : undefined}>
      {out}
    </Tag>
  );
}

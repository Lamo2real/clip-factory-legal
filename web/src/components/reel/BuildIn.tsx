// Build-in (CONTRACTS §100.2): the reel's cards arriving one after another, only when data ARRIVES. A list that is
// already there when its page opens stays still (page changes stay still, §79 M12; pass `initial` only when the
// caller knows this mount is the list's first load). Items that come in after that (empty to filled, a live item)
// rise in, 60 ms apart (--stagger-list), the 9th and later together with the 8th, so a list is in within 700 ms.
// A re-render with the same keys, a filter or a sort never plays it again (filters keep listRise's slide). A recap
// row passes stagger="none": all at once. Calm motion: nothing moves.
import { Children, isValidElement, useState, type CSSProperties, type Key, type ReactNode } from "react";
import { pixelCalm } from "../../lib/pixel.ts";

export const BUILD_CAP = 8;

type Stagger = "list" | "hero" | "none";

interface Seen {
  keys: ReadonlySet<Key>;
  /** The items arriving now, with their place in the wave. */
  arriving: ReadonlyMap<Key, number>;
}

const keysOf = (children: ReactNode): Key[] =>
  Children.toArray(children)
    .filter(isValidElement)
    .map((c, i) => c.key ?? i);

export function BuildIn({ as = "div", children, stagger = "list", initial = false, className, style }: { as?: "div" | "ul" | "ol"; children: ReactNode; stagger?: Stagger; initial?: boolean; className?: string; style?: CSSProperties }) {
  const keys = keysOf(children);
  const [seen, setSeen] = useState<Seen>(() => ({ keys: new Set(initial ? [] : keys), arriving: new Map() }));
  // Derived state from the previous render (React's own pattern): only keys never seen before arrive.
  const fresh = keys.filter((k) => !seen.keys.has(k));
  if (fresh.length) {
    const calm = pixelCalm();
    setSeen({ keys: new Set([...seen.keys, ...fresh]), arriving: calm ? new Map() : new Map(fresh.map((k, i) => [k, Math.min(i, BUILD_CAP - 1)])) });
  }
  const Item = as === "div" ? "div" : "li";
  const Tag = as;
  return (
    <Tag className={`build-in build-in--${stagger}${className ? ` ${className}` : ""}`} style={style}>
      {Children.toArray(children)
        .filter(isValidElement)
        .map((child, i) => {
          const key = child.key ?? i;
          const at = seen.arriving.get(key);
          return (
            <Item key={key} className="build-in__item" data-arrive={at === undefined ? undefined : ""} style={at === undefined ? undefined : ({ "--i": at } as CSSProperties)}>
              {child}
            </Item>
          );
        })}
    </Tag>
  );
}

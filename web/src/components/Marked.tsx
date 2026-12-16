// A status line's ✓ and ✗ drawn as the app's own icons (owner-facing copy, 2026-12-14): never a font glyph that
// changes shape from device to device. The words stay exactly as the API and the web send them: the glyph itself is
// kept for screen readers and for copying (sr-only), and the icon beside it is decoration only.
import { Fragment, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";

const MARKS = /([✓✗])/;

/**
 * `text` with each ✓ as a check and each ✗ as a cross. `bare` hides the glyph without an icon, for a pill or a fold
 * that already shows its own status icon. `plain` renders the words between the marks (for example Rich's bold).
 */
export function Marked({ text, bare = false, plain }: { text: string; bare?: boolean; plain?: (words: string) => ReactNode }): ReactNode {
  if (!MARKS.test(text)) return plain ? plain(text) : text;
  return text.split(MARKS).map((part, i) => {
    if (part !== "✓" && part !== "✗") return part ? <Fragment key={i}>{plain ? plain(part) : part}</Fragment> : null;
    return (
      <Fragment key={i}>
        {bare ? null : <Icon name={part === "✓" ? "check" : "x"} size={16} className="icon mark-icon" data-mark={part === "✓" ? "ok" : "no"} />}
        <span className="sr-only">{part}</span>
      </Fragment>
    );
  });
}

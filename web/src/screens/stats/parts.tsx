// Small shared pieces of the Statistics page: a card's one folded explanation, the row of platform marks that says
// where a number comes from, each platform's series colour (stats.css --sx-*), and the way into the price editor.
import type { ReactNode } from "react";
import type { Platform } from "../../api/types.ts";
import { Icon } from "../../components/Icon.tsx";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { PLATFORM_LABEL } from "../../lib/format.ts";
import { prefersReducedMotion } from "../../lib/prefs.ts";

/** Each platform's series colour in the charts (declared on .stats in stats.css). */
export const SERIES: Record<Platform, string> = {
  youtube: "var(--sx-youtube)",
  tiktok: "var(--sx-tiktok)",
  instagram: "var(--sx-instagram)",
  facebook: "var(--sx-facebook)",
  x: "var(--sx-x)",
};

/** A card's one explanation, folded (the app's `cr-fold`). */
export function Fold({ q = "How it works", children, className = "", id, open }: { q?: string; children: ReactNode; className?: string; id?: string; open?: boolean }) {
  return (
    <details id={id} className={`cr-fold sx-fold ${className}`} open={open}>
      <summary className="cr-fold__q">
        <Icon name="info" size={18} />
        <span>{q}</span>
        <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
      </summary>
      <div className="cr-fold__body">{children}</div>
    </details>
  );
}

/** Where a number comes from: the platforms' real marks, small. Nothing for none. */
export function Coverage({ platforms, label = "From" }: { platforms: readonly Platform[]; label?: string }) {
  if (!platforms.length) return null;
  const names = platforms.map((p) => PLATFORM_LABEL[p]).join(", ");
  return (
    <span className="sx-cover" role="img" aria-label={`${label} ${names}`}>
      {platforms.map((p) => (
        <PlatformMark key={p} platform={p} size={14} />
      ))}
    </span>
  );
}

/** A section's heading row: the title and, at the right, a short note. */
export function SectionHead({ id, title, note }: { id: string; title: string; note?: ReactNode }) {
  return (
    <div className="sx-head">
      <h2 className="sx-head__title" id={id}>
        {title}
      </h2>
      {note ? <span className="sx-head__note">{note}</span> : null}
    </div>
  );
}

export const PRICES_ID = "sx-prices";
export const PAID_INPUT_ID = "sx-paid";

/** Opens the price editor (folded inside "Cost and value"), brings it into view and puts the cursor in the field. */
export function openPrices() {
  const fold = document.getElementById(PRICES_ID) as HTMLDetailsElement | null;
  if (!fold) return;
  fold.open = true;
  fold.scrollIntoView?.({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
  document.getElementById(PAID_INPUT_ID)?.focus({ preventScroll: true });
}

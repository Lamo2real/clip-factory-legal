// Clip page › Compare (docs/CONTRACTS.md §91): this clip next to one other posted clip, totals on every app. Folded
// so the clip's own numbers come first; the list of clips loads only when the fold opens.
import { useState } from "react";
import { api, friendlyMessage } from "../../api/index.ts";
import type { Clip, ClipPerformance } from "../../api/types.ts";
import { Icon } from "../../components/Icon.tsx";
import { Button } from "../../components/ui.tsx";
import { full } from "../../lib/metrics.ts";
import { compareRows } from "./numbers.ts";

export const COMPARE_CHOICES = 6;

export function ClipCompare({ perf }: { perf: ClipPerformance }) {
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Clip[] | null>(null);
  const [other, setOther] = useState<ClipPerformance | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadChoices() {
    setError(null);
    try {
      const clips = await api().listClips({ status: "posted" });
      setChoices(clips.filter((c) => c.clipId !== perf.clip.clipId).slice(0, COMPARE_CHOICES));
    } catch (e) {
      setError(friendlyMessage(e));
    }
  }

  async function pick(clipId: string) {
    setBusy(clipId);
    setError(null);
    try {
      setOther(await api().clipPerformance(clipId));
    } catch (e) {
      setError(friendlyMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="perf-num perf-cmp glass" data-help="clip-compare">
      <details
        className="cr-fold"
        onToggle={(e) => {
          const now = (e.currentTarget as HTMLDetailsElement).open;
          setOpen(now);
          if (now && choices === null) void loadChoices();
        }}
      >
        <summary className="cr-fold__q">
          <Icon name="chart" size={18} />
          <span>Compare with another clip</span>
          <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
        </summary>
        {open ? (
          <div className="cr-fold__body">
            {error ? (
              <p className="perf-cmp__error" role="alert">
                {error}{" "}
                <Button size="sm" icon="retry" onClick={() => (choices === null ? void loadChoices() : setError(null))}>
                  Try again
                </Button>
              </p>
            ) : null}
            {other ? (
              <CompareTable a={perf} b={other} onChange={() => setOther(null)} />
            ) : choices === null ? (
              error ? null : (
                <p className="muted">Loading…</p>
              )
            ) : choices.length === 0 ? (
              <p className="muted">Post one more clip to compare.</p>
            ) : (
              <ul className="perf-cmp__choices" aria-label="Pick a clip">
                {choices.map((c) => (
                  <li key={c.clipId}>
                    <button type="button" className="perf-cmp__choice" data-press="" aria-busy={busy === c.clipId || undefined} onClick={() => void pick(c.clipId)}>
                      {c.coverUrl ? <img className="perf-cmp__cover" src={c.coverUrl} alt="" /> : <span className="perf-cmp__cover" aria-hidden="true" />}
                      <span className="perf-cmp__hook user-text">{c.hook}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </details>
    </section>
  );
}

export function CompareTable({ a, b, onChange }: { a: ClipPerformance; b: ClipPerformance; onChange: () => void }) {
  const rows = compareRows(a, b);
  return (
    <div className="perf-cmp__result">
      <table className="perf-cmp__table">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Number</span>
            </th>
            <th scope="col">This clip</th>
            <th scope="col" className="user-text">
              {b.clip.hook}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} data-more={r.more}>
              <th scope="row">{r.label}</th>
              <td className={r.more === "a" ? "is-more" : undefined}>{full(r.a)}</td>
              <td className={r.more === "b" ? "is-more" : undefined}>{full(r.b)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button size="sm" icon="retry" onClick={onChange}>
        Pick another
      </Button>
    </div>
  );
}

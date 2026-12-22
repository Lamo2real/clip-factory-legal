// The small Benchmarks editor inside "Cost and value": what ads would cost per 1,000 views (USD, empty = not set) and
// how many minutes one clip would take to edit by hand. Saved with the app's own settings save (PUT /v1/settings
// merges only the keys sent), then the page reads its numbers again.
import { useId, useState } from "react";
import type { StatsBenchmarks } from "../../api/types.ts";
import { useSessionIfAny } from "../../app/session.tsx";
import { Button } from "../../components/ui.tsx";
import { parseBenchmark } from "../../lib/statsView.ts";

export const PAID_MAX = 100;
export const MINUTES_MIN = 1;
export const MINUTES_MAX = 240;

export function Benchmarks({ current, onSaved }: { current: StatsBenchmarks; onSaved: () => void }) {
  const session = useSessionIfAny();
  const id = useId();
  const [paid, setPaid] = useState(current.paidPer1000Usd === null ? "" : String(current.paidPer1000Usd));
  const [minutes, setMinutes] = useState(String(current.editMinutesPerClip));
  const [saving, setSaving] = useState(false);
  const paidN = parseBenchmark(paid, 0, PAID_MAX, { allowEmpty: true, exclusiveMin: true });
  const minN = parseBenchmark(minutes, MINUTES_MIN, MINUTES_MAX);
  const paidBad = paidN === undefined;
  const minBad = minN === undefined || minN === null;
  const changed = !paidBad && !minBad && (paidN !== current.paidPer1000Usd || minN !== current.editMinutesPerClip);

  async function save(): Promise<boolean> {
    if (!session || paidBad || minBad) return false;
    setSaving(true);
    try {
      const patch: Partial<StatsBenchmarks> = {};
      if (paidN !== current.paidPer1000Usd) patch.paidPer1000Usd = paidN as number | null;
      if (minN !== current.editMinutesPerClip) patch.editMinutesPerClip = minN as number;
      const next: StatsBenchmarks = { ...current, ...patch };
      const saved = await session.saveSettings({ statsBenchmarks: next }, { send: { statsBenchmarks: patch } });
      if (!saved) return false;
      onSaved();
      return true;
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="sx-bench"
      aria-label="Benchmarks"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed) void save();
      }}
    >
      <div className="field">
        <label className="field__label" htmlFor={`${id}-paid`}>
          Ads price per 1,000 views
        </label>
        <div className="sx-bench__input">
          <span className="sx-bench__unit" aria-hidden="true">
            $
          </span>
          <input
            id={`${id}-paid`}
            className="input"
            inputMode="decimal"
            autoComplete="off"
            placeholder="Not set"
            value={paid}
            aria-invalid={paidBad || undefined}
            aria-describedby={paidBad ? `${id}-paid-bad` : undefined}
            onChange={(e) => setPaid(e.target.value)}
          />
        </div>
        {paidBad ? (
          <span className="field__status is-bad" id={`${id}-paid-bad`}>
            Above $0, up to ${PAID_MAX}.
          </span>
        ) : null}
      </div>
      <div className="field">
        <label className="field__label" htmlFor={`${id}-min`}>
          Editing minutes per clip
        </label>
        <input
          id={`${id}-min`}
          className="input"
          inputMode="numeric"
          autoComplete="off"
          value={minutes}
          aria-invalid={minBad || undefined}
          aria-describedby={minBad ? `${id}-min-bad` : undefined}
          onChange={(e) => setMinutes(e.target.value)}
        />
        {minBad ? (
          <span className="field__status is-bad" id={`${id}-min-bad`}>
            {MINUTES_MIN} to {MINUTES_MAX}.
          </span>
        ) : null}
      </div>
      <Button type="button" variant="glass" onClick={() => save()} size="md" icon="check" act="save" loading={saving} disabled={!changed || !session} className="sx-bench__save">
        Save
      </Button>
    </form>
  );
}

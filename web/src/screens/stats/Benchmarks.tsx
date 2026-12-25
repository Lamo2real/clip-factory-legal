// The small price editor inside "Cost and value": what ads would cost per 1,000 views (USD, empty = not set), in
// general and per country, and how many minutes one clip would take to edit by hand. Saved with the app's own settings save (PUT /v1/settings
// merges only the keys sent), then the page reads its numbers again.
import { useId, useState } from "react";
import type { SettingsPut, StatsBenchmarks } from "../../api/types.ts";
import { useSessionIfAny } from "../../app/session.tsx";
import { Button } from "../../components/ui.tsx";
import { countryName, parseBenchmark } from "../../lib/statsView.ts";
import { PAID_INPUT_ID } from "./parts.tsx";

export const PAID_MAX = 100;
export const MINUTES_MIN = 1;
export const MINUTES_MAX = 240;

export function Benchmarks({ current, countries, onSaved }: { current: StatsBenchmarks; countries: readonly string[]; onSaved: () => void }) {
  const session = useSessionIfAny();
  const id = useId();
  const [paid, setPaid] = useState(current.paidPer1000Usd === null ? "" : String(current.paidPer1000Usd));
  const [minutes, setMinutes] = useState(String(current.editMinutesPerClip));
  const stored = current.paidByCountry ?? {};
  const codes = [...new Set([...countries, ...Object.keys(stored)])];
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(stored).map(([c, v]) => [c, String(v)])));
  const [saving, setSaving] = useState(false);
  const parsed = codes.map((c) => [c, parseBenchmark(prices[c] ?? "", 0, PAID_MAX, { allowEmpty: true, exclusiveMin: true })] as const);
  const byPatch: Record<string, number | null> = {};
  for (const [c, v] of parsed) if (v !== undefined && v !== (stored[c] ?? null)) byPatch[c] = v;
  const countryBad = parsed.some(([, v]) => v === undefined);
  const paidN = parseBenchmark(paid, 0, PAID_MAX, { allowEmpty: true, exclusiveMin: true });
  const minN = parseBenchmark(minutes, MINUTES_MIN, MINUTES_MAX);
  const paidBad = paidN === undefined;
  const minBad = minN === undefined || minN === null;
  const changed = !paidBad && !minBad && !countryBad && (paidN !== current.paidPer1000Usd || minN !== current.editMinutesPerClip || Object.keys(byPatch).length > 0);

  async function save(): Promise<boolean> {
    if (!session || paidBad || minBad || countryBad) return false;
    setSaving(true);
    try {
      const patch: NonNullable<SettingsPut["statsBenchmarks"]> = {};
      if (paidN !== current.paidPer1000Usd) patch.paidPer1000Usd = paidN as number | null;
      if (minN !== current.editMinutesPerClip) patch.editMinutesPerClip = minN as number;
      if (Object.keys(byPatch).length) patch.paidByCountry = byPatch;
      const by = { ...stored };
      for (const [c, v] of Object.entries(byPatch)) {
        if (v === null) delete by[c];
        else by[c] = v;
      }
      const next: StatsBenchmarks = { paidPer1000Usd: paidN as number | null, editMinutesPerClip: minN as number, paidByCountry: by };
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
      aria-label="Prices"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed) void save();
      }}
    >
      <div className="field">
        <label className="field__label" htmlFor={PAID_INPUT_ID}>
          Ads price per 1,000 views
        </label>
        <div className="sx-bench__input">
          <span className="sx-bench__unit" aria-hidden="true">
            $
          </span>
          <input
            id={PAID_INPUT_ID}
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
      {codes.length ? (
        <fieldset className="sx-bench__countries">
          <legend>Ads price in each country (empty: the general price)</legend>
          {codes.map((c) => {
            const bad = parsed.find(([k]) => k === c)?.[1] === undefined;
            return (
              <div key={c} className="field">
                <label className="field__label" htmlFor={`${id}-c-${c}`}>
                  {countryName(c)}
                </label>
                <div className="sx-bench__input">
                  <span className="sx-bench__unit" aria-hidden="true">
                    $
                  </span>
                  <input
                    id={`${id}-c-${c}`}
                    className="input"
                    inputMode="decimal"
                    autoComplete="off"
                    value={prices[c] ?? ""}
                    aria-invalid={bad || undefined}
                    onChange={(e) => setPrices((p) => ({ ...p, [c]: e.target.value }))}
                  />
                </div>
                {bad ? <span className="field__status is-bad">Above $0, up to ${PAID_MAX}.</span> : null}
              </div>
            );
          })}
        </fieldset>
      ) : null}
      <Button type="button" variant="glass" onClick={() => save()} size="md" icon="check" act="save" loading={saving} disabled={!changed || !session} className="sx-bench__save">
        Save
      </Button>
    </form>
  );
}

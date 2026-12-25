// "Audiences" (inside What works): who each creator's clips are for, as the owner sees it, and how each audience does
// against the average. The owner names them in a small editor (one field per creator); they are saved with the app's
// own settings save, merged per creator, and the page reads its numbers again.
import { useId, useState } from "react";
import type { StatsGroup, StatsLearn } from "../../api/types.ts";
import { useSessionIfAny } from "../../app/session.tsx";
import { Sheet } from "../../components/Sheet.tsx";
import { Button } from "../../components/ui.tsx";
import { audienceLine, fmtCount, fmtLift, fmtRate, liftTone } from "../../lib/statsView.ts";

export const AUDIENCE_MAX = 40;
const SUGGESTIONS = ["Gamers", "Students", "Parents", "Sports fans", "Music fans", "Young adults"];

function Editor({ creators, onClose, onSaved }: { creators: readonly StatsGroup[]; onClose: () => void; onSaved: () => void }) {
  const session = useSessionIfAny();
  const id = useId();
  const stored = session?.me?.settings.statsAudiences ?? {};
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(creators.map((c) => [c.key, stored[c.key] ?? ""])));
  const [saving, setSaving] = useState(false);

  async function save() {
    const patch: Record<string, string | null> = {};
    const next = { ...stored };
    for (const c of creators) {
      const value = (text[c.key] ?? "").trim();
      if (value === (stored[c.key] ?? "")) continue;
      patch[c.key] = value || null;
      if (value) next[c.key] = value;
      else delete next[c.key];
    }
    if (!Object.keys(patch).length) return onClose();
    if (!session) return;
    setSaving(true);
    const saved = await session.saveSettings({ statsAudiences: next }, { send: { statsAudiences: patch } });
    setSaving(false);
    if (!saved) return;
    onClose();
    onSaved();
  }

  return (
    <Sheet
      title="Who watches each creator?"
      onClose={onClose}
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" act="save" loading={saving} disabled={!session} onClick={() => void save()}>
            Save
          </Button>
        </>
      }
    >
      <datalist id={`${id}-s`}>
        {[...new Set([...Object.values(stored), ...SUGGESTIONS])].map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <form
        className="sx-audform"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {creators.map((c, i) => (
          <div key={c.key} className="field">
            <label className="field__label" htmlFor={`${id}-${i}`}>
              {c.label}
            </label>
            <input
              id={`${id}-${i}`}
              className="input"
              list={`${id}-s`}
              maxLength={AUDIENCE_MAX}
              autoComplete="off"
              placeholder="Like Gamers or Parents"
              value={text[c.key] ?? ""}
              onChange={(e) => setText((t) => ({ ...t, [c.key]: e.target.value }))}
            />
          </div>
        ))}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

export function Audiences({ learn, onSaved }: { learn: StatsLearn; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const rows = learn.byAudience ?? [];
  const without = learn.creatorsWithoutAudience ?? 0;
  const best = audienceLine(rows);
  const button = learn.byCreator.length ? (
    <Button size="sm" className="sx-audience__edit" onClick={() => setEditing(true)}>
      {rows.length ? "Edit audiences" : "Add audiences"}
    </Button>
  ) : null;
  return (
    <div className={`sx-block sx-audience${rows.length ? "" : " sx-noprint"}`}>
      <div className="sx-block__head">
        <h3 className="sx-sub" id="sx-aud-h">
          Audiences
        </h3>
        {button}
      </div>
      {rows.length ? (
        <>
          {best ? <p className="sx-best">{best}</p> : null}
          <table className="sx-table sx-stack" role="table" aria-labelledby="sx-aud-h">
            <thead role="rowgroup">
              <tr role="row">
                {["Audience", "Clips", "Views per clip", "vs average", "Finish", "Engagement", "Share rate"].map((h, i) => (
                  <th key={h} scope="col" role="columnheader" className={i ? "is-num" : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {rows.map((g) => (
                <tr key={g.key} role="row">
                  <th scope="row" role="rowheader">
                    {g.label}
                  </th>
                  <td role="cell" className="is-num" data-label="Clips">
                    {g.clips}
                  </td>
                  <td role="cell" className="is-num" data-label="Per clip">
                    {fmtCount(g.viewsPerClip)}
                  </td>
                  <td role="cell" className={`is-num sx-lift is-${liftTone(g.lift)}`} data-label="vs average">
                    {fmtLift(g.lift)}
                  </td>
                  <td role="cell" className="is-num" data-label="Finish">
                    {fmtRate(g.completion)}
                    {g.completion !== null && g.completionClips < g.clips ? <span className="sx-from">{` ${g.completionClips} of ${g.clips} clips`}</span> : null}
                  </td>
                  <td role="cell" className="is-num" data-label="Engaged">
                    {fmtRate(g.engagementRate)}
                  </td>
                  <td role="cell" className="is-num" data-label="Share rate">
                    {fmtRate(g.shareRate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {without ? <p className="sx-note sx-without">{without === 1 ? "1 creator has no audience yet." : `${without} creators have no audience yet.`}</p> : null}
        </>
      ) : (
        <p className="sx-none">{learn.byCreator.length ? "Name each creator's audience to compare them." : "Post a few clips and this fills in."}</p>
      )}
      {editing ? <Editor creators={learn.byCreator} onClose={() => setEditing(false)} onSaved={onSaved} /> : null}
    </div>
  );
}

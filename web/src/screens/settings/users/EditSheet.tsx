// One person's sheet (docs/CONTRACTS.md §109.7): their name and jobs a month, send the email again, pause, delete.
import { useId, useState } from "react";
import { api } from "../../../api/index.ts";
import { friendlyMessage } from "../../../api/errors.ts";
import type { Person } from "../../../api/types.ts";
import { JOB_LIMIT_MAX, JOB_LIMIT_MIN, NAME_MAX, firstName, jobsLine, rowWord } from "../../../api/users.ts";
import { Sheet } from "../../../components/Sheet.tsx";
import { useToast } from "../../../components/Toasts.tsx";
import { Button, Stepper, Toggle } from "../../../components/ui.tsx";
import { PressLabel } from "../../../lib/press.tsx";

export function EditSheet({
  person,
  defaultLimit,
  onClose,
  onChanged,
  onDelete,
}: {
  person: Person;
  /** The limit a new person gets: shown when this person has none stored. */
  defaultLimit: number;
  onClose: () => void;
  /** The server's newest copy of the person (a save, a pause, an email). */
  onChanged: (person: Person) => void;
  onDelete: () => void;
}) {
  const id = useId();
  const toast = useToast();
  const [name, setName] = useState(person.name);
  const [limit, setLimit] = useState(person.jobLimit ?? defaultLimit);
  const [busy, setBusy] = useState<"save" | "mail" | "pause" | null>(null);
  const [shownPaused, setShownPaused] = useState(person.status === "paused");
  const invited = person.status === "invited";
  const changed = name.trim() !== person.name || limit !== person.jobLimit;
  const nameOk = name.trim().length > 0 && name.trim().length <= NAME_MAX;

  async function save() {
    if (!nameOk || !changed) return false;
    setBusy("save");
    try {
      const patch: { name?: string; jobLimit?: number } = {};
      if (name.trim() !== person.name) patch.name = name.trim();
      if (limit !== person.jobLimit) patch.jobLimit = limit;
      const next = await api().updateUser(person.id, patch);
      onChanged(next);
      toast.success("Saved.");
      onClose();
      return true;
    } catch (e) {
      toast.error(friendlyMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function mail() {
    setBusy("mail");
    try {
      const out = await api().resendUser(person.id);
      toast.success(out.kind === "invite" ? `The invite is on its way to ${firstName(person.name)}.` : `A new password is on its way to ${firstName(person.name)}.`);
      return true;
    } catch (e) {
      toast.error(friendlyMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function pause(paused: boolean) {
    const before = shownPaused;
    setShownPaused(paused);
    setBusy("pause");
    try {
      const next = await api().updateUser(person.id, { enabled: !paused });
      onChanged(next);
      toast.success(paused ? `${firstName(person.name)} is paused.` : `${firstName(person.name)} is back.`);
    } catch (e) {
      setShownPaused(before);
      toast.error(friendlyMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet
      title={person.name}
      onClose={onClose}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button variant="primary" act="save" loading={busy === "save"} disabled={!changed || !nameOk} onClick={save}>
            <PressLabel state={busy === "save" ? "busy" : "idle"}>Save</PressLabel>
          </Button>
        </>
      }
    >
      <div className="people-form">
        <p className="people-form__who">
          <span className="user-text">{person.email}</span>
          <span className="people-form__dot" aria-hidden="true">
            ·
          </span>
          <span>{rowWord(person)}</span>
          <span className="people-form__dot" aria-hidden="true">
            ·
          </span>
          <span>{jobsLine(person)}</span>
        </p>
        <div className="field">
          <label className="field__label" htmlFor={`${id}-n`}>
            Name
          </label>
          <input id={`${id}-n`} className="input" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!nameOk || undefined} />
        </div>
        <div className="people-form__limit">
          <span className="field__label">Jobs per month</span>
          <Stepper label="Jobs per month" value={limit} min={JOB_LIMIT_MIN} max={JOB_LIMIT_MAX} onChange={setLimit} />
        </div>
        {person.status === "paused" ? null : (
          <Button variant="glass" icon="retry" act="retry" loading={busy === "mail"} onClick={mail} block>
            {invited ? "Send invite again" : "Send new password"}
          </Button>
        )}
        <Toggle label="Paused" description={invited ? "They can be paused once they have joined." : person.list === "left" && shownPaused ? "They left the list. They have to join again themselves." : "They are signed out and can't use Clip Factory."} checked={shownPaused} disabled={busy === "pause" || person.status === "invited" || (person.list === "left" && shownPaused)} onChange={(v) => void pause(v)} />
        <Button variant="danger" icon="trash" act="delete" onClick={onDelete} block>
          Delete {firstName(person.name)}
        </Button>
      </div>
    </Sheet>
  );
}

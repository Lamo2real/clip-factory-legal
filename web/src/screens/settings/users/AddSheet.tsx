// "Add person" (docs/CONTRACTS.md §109.7): a name, an email, how many jobs a month. One button sends the invitation.
import { useId, useState, type FormEvent } from "react";
import { api } from "../../../api/index.ts";
import { ApiError, friendlyMessage } from "../../../api/errors.ts";
import type { Person } from "../../../api/types.ts";
import { JOB_LIMIT_MAX, JOB_LIMIT_MIN, NAME_MAX, personProblem } from "../../../api/users.ts";
import { Sheet } from "../../../components/Sheet.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { Button, Stepper } from "../../../components/ui.tsx";
import { useAction } from "../../../lib/motion.ts";
import { PressLabel } from "../../../lib/press.tsx";

export function AddSheet({
  defaultLimit,
  invitesLeft,
  onClose,
  onAdded,
}: {
  defaultLimit: number;
  invitesLeft: number;
  onClose: () => void;
  onAdded: (person: Person) => void;
}) {
  const id = useId();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [limit, setLimit] = useState(defaultLimit);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ field: "name" | "email" | null; text: string } | null>(null);
  const send = useAction("send");
  const none = invitesLeft <= 0;

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (none) {
      setProblem({ field: null, text: "No more invites today. Try again tomorrow." });
      send.fail();
      return;
    }
    const wrong = personProblem({ name, email });
    if (wrong) {
      setProblem(wrong);
      send.fail();
      return;
    }
    setProblem(null);
    setBusy(true);
    try {
      const person = await api().createUser({ name: name.trim(), email: email.trim().toLowerCase(), jobLimit: limit });
      onAdded(person);
    } catch (err) {
      send.fail();
      if (err instanceof ApiError && err.code === "email_taken") setProblem({ field: "email", text: "Someone already has that email." });
      else if (err instanceof ApiError && err.code === "daily_email_limit") setProblem({ field: null, text: "No more invites today. Try again tomorrow." });
      else setProblem({ field: err instanceof ApiError && (err.field === "name" || err.field === "email") ? err.field : null, text: friendlyMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      title="Add a person"
      onClose={onClose}
      actions={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form={`${id}-f`} variant="primary" act={send} playOnClick={false} loading={busy}>
            <PressLabel state={busy ? "busy" : "idle"}>Send invite</PressLabel>
          </Button>
        </>
      }
    >
      <form id={`${id}-f`} className="people-form" onSubmit={submit} noValidate>
        <div className="field">
          <label className="field__label" htmlFor={`${id}-n`}>
            Name
          </label>
          <input
            id={`${id}-n`}
            className="input"
            autoComplete="off"
            maxLength={NAME_MAX + 10}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={problem?.field === "name" || undefined}
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor={`${id}-e`}>
            Email
          </label>
          <input
            id={`${id}-e`}
            className="input"
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={problem?.field === "email" || undefined}
          />
        </div>
        <div className="people-form__limit">
          <span className="field__label" id={`${id}-l`}>
            Jobs per month
          </span>
          <Stepper label="Jobs per month" value={limit} min={JOB_LIMIT_MIN} max={JOB_LIMIT_MAX} onChange={setLimit} />
        </div>
        {problem ? (
          <p className="form-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{problem.text}</span>
          </p>
        ) : invitesLeft <= 3 ? (
          <p className="field__hint">{none ? "No more invites today." : `${invitesLeft} ${invitesLeft === 1 ? "invite" : "invites"} left today.`}</p>
        ) : null}
      </form>
    </Sheet>
  );
}

// "Delete Sam?" (docs/CONTRACTS.md §109.7): says exactly what goes, and asks twice on purpose: the button arms on the
// first tap ("Tap again to delete Sam") and deletes on the second. Cancel is first, so it holds the focus.
import { useEffect, useRef, useState } from "react";
import { api } from "../../../api/index.ts";
import { friendlyMessage } from "../../../api/errors.ts";
import type { Person } from "../../../api/types.ts";
import { firstName } from "../../../api/users.ts";
import { Sheet } from "../../../components/Sheet.tsx";
import { useToast } from "../../../components/Toasts.tsx";
import { Button } from "../../../components/ui.tsx";

/** How long the armed button waits for the second tap. */
export const ARMED_MS = 5000;

export function DeleteSheet({ person, onClose, onDeleting }: { person: Person; onClose: () => void; onDeleting: (person: Person) => void }) {
  const toast = useToast();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const who = firstName(person.name);

  async function press() {
    if (!armed) {
      setArmed(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setArmed(false), ARMED_MS);
      return;
    }
    setBusy(true);
    try {
      onDeleting(await api().deleteUser(person.id));
    } catch (e) {
      setBusy(false);
      setArmed(false);
      toast.error(friendlyMessage(e));
      return false;
    }
  }

  return (
    <Sheet
      title={`Delete ${who}?`}
      onClose={onClose}
      actions={
        <>
          <Button variant="glass" onClick={onClose} disabled={busy}>
            Keep {who}
          </Button>
          <Button variant="danger" icon="trash" act={armed ? "delete" : undefined} loading={busy} onClick={press}>
            {armed ? `Tap again to delete ${who}` : `Delete ${who}`}
          </Button>
        </>
      }
    >
      <span className="user-text">{person.email}</span>: their clips, accounts and settings will be gone for good. This can't be undone.
    </Sheet>
  );
}

// A person the owner invited sees how many jobs they have used and when they come back (CONTRACTS §110), on Home right
// above where they start one: "7 of 20 jobs · back on 1 Jan". The owner has no limit and sees nothing.
import { useSession } from "../../app/session.tsx";
import { usageLine } from "../../api/users.ts";

export function JobsLeft() {
  const { me } = useSession();
  const line = me?.role === "member" ? usageLine(me.usage) : null;
  if (!line) return null;
  const empty = !!me?.usage?.jobLimit && me.usage.jobsThisMonth >= me.usage.jobLimit;
  return (
    <p className={`jobs-left${empty ? " is-empty" : ""}`} role="status" data-help="jobs-left">
      {line}
    </p>
  );
}

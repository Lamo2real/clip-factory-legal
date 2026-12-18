// Settings › People › Sign-ups (docs/CONTRACTS.md §111). The owner's switch for self sign-up, how many new people a day,
// and how many jobs a month each of them gets. It ships off: nobody can sign up until the owner switches it on.
import { useRef } from "react";
import { api } from "../../../api/index.ts";
import { friendlyMessage } from "../../../api/errors.ts";
import type { SignupConfig } from "../../../api/types.ts";
import { CAP_MAX, CAP_MIN, JOB_LIMIT_MAX, JOB_LIMIT_MIN } from "../../../api/users.ts";
import { Stepper, Toggle, Skeleton, ErrorPanel } from "../../../components/ui.tsx";
import { useToast } from "../../../components/Toasts.tsx";
import { useLoad } from "../../../lib/hooks.ts";

export function SignupSwitch() {
  const { data, error, reload, setData } = useLoad<SignupConfig>(() => api().getSignupConfig(), "", "signup-config");
  const toast = useToast();
  const latest = useRef(0);

  async function save(change: Partial<Pick<SignupConfig, "open" | "dailyCap" | "jobLimit">>) {
    if (!data) return;
    const before = data;
    const mine = ++latest.current;
    setData((d) => (d ? { ...d, ...change } : d));
    try {
      const next = await api().putSignupConfig(change);
      if (mine === latest.current) setData(() => next);
    } catch (e) {
      if (mine === latest.current) setData(() => before);
      toast.error(friendlyMessage(e));
    }
  }

  if (error && !data) return <ErrorPanel message={error} onRetry={() => void reload()} />;
  if (!data) return <Skeleton className="line-skel" />;
  return (
    <div className="people-signup">
      <Toggle
        label="Let people sign up"
        description={data.open ? "Anyone can sign up. They agree to your emails." : "Off. Nobody can sign up by themselves."}
        checked={data.open}
        onChange={(v) => void save({ open: v })}
      />
      <div className="people-signup__row">
        <span className="field__label">New people a day</span>
        <Stepper
          label="New people a day"
          value={data.dailyCap}
          min={CAP_MIN}
          max={CAP_MAX}
          onChange={(n) => void save({ dailyCap: n })}
        />
      </div>
      <div className="people-signup__row">
        <span className="field__label">Jobs a month each</span>
        <Stepper
          label="Jobs a month each"
          value={data.jobLimit}
          min={JOB_LIMIT_MIN}
          max={JOB_LIMIT_MAX}
          onChange={(n) => void save({ jobLimit: n })}
        />
      </div>
      {data.usedToday !== undefined ? (
        <p className="field__hint">{`${data.usedToday} of ${data.dailyCap} sign-ups today.`}</p>
      ) : null}
    </div>
  );
}

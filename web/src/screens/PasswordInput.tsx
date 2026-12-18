import { useState, type InputHTMLAttributes } from "react";
import { Icon } from "../components/Icon.tsx";
import { ActGlyph } from "../components/ui.tsx";
import { useAction } from "../lib/motion.ts";

/** A password field with a Show / Hide button, so a typo can be seen before it costs a sign-in attempt. */
export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className">) {
  const [shown, setShown] = useState(false);
  // The eye blinks as the password shows or hides (§20.11 (d) `blink`).
  const blink = useAction("blink");
  return (
    <div className="password">
      <input {...props} className="input password__input" type={shown ? "text" : "password"} />
      <button
        type="button"
        className="password__toggle"
        aria-pressed={shown}
        aria-controls={props.id}
        data-act="blink"
        onClick={() => {
          setShown((v) => !v);
          blink.play();
        }}
      >
        <ActGlyph act={blink}>
          <Icon name="eye" size={18} />
        </ActGlyph>
        <span>{shown ? "Hide" : "Show"}</span>
      </button>
    </div>
  );
}

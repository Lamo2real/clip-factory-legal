// A number that rolls like an odometer when it changes while it is on screen: each digit that changed slides up
// (the number grew) or down (it shrank) to its new value. The first number is just shown, never rolled. Under
// reduced motion (the setting or the system) the number is swapped with no roll. At rest the markup is the plain
// text alone; while rolling, screen readers get only the final number (the digits are aria-hidden).
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { prefersReducedMotion } from "../lib/prefs.ts";

/** One roll, start to end. `--roll-dur` in styles/roll.css says the same (test/roll.test.tsx). */
export const ROLL_MS = 750;
/** The pop when a number goes up (`pop`): 1 to 1.12 and back on --ease-pop (styles/pixel.css .roll--pop). */
export const ROLL_POP_MS = 240;

export type RollDir = "up" | "down";

const isDigit = (c: string | undefined): c is string => c !== undefined && c >= "0" && c <= "9";
/** The marks between digits (".", ",", ":"): their own span, so a monospace face can pull them in (styles/roll.css). */
const isSep = (c: string | undefined): c is string => c === "." || c === "," || c === ":";

/** One character of a number: a digit in its box, a separator in its span, anything else ("K", "$", "+") as text. */
function cell(c: string, key: number | string): ReactNode {
  if (isDigit(c)) return <span key={key} className="dg">{c}</span>;
  if (isSep(c)) return <span key={key} className="ds">{c}</span>;
  return c;
}

/**
 * Tabular digits by box (styles/roll.css): Fugaz One and Fraunces have no tabular figures, so `tabular-nums` does
 * nothing in them. Each digit sits in its own box 1ch wide (the face's "0", its widest digit, at the weight in use),
 * centred, so "1" and "8" take the same room and a number that changes never nudges what is beside it. In a face with
 * tabular figures (JetBrains Mono, Inter) 1ch is every digit's own width, so the box adds nothing. Separators and
 * letters keep their own width; never a digit's box. The text itself is unchanged (textContent is still "26.8K").
 */
export function boxDigits(text: string): ReactNode[] {
  return [...text].map((c, i) => cell(c, i));
}

/**
 * What a counting number lacks to be as wide as where it ends: the missing digits (boxes) and the missing other
 * characters (the "," of "1,234"), drawn as empty space after it. No text of their own: textContent stays the number.
 */
export function ghostsFor(now: string, final: string): { digits: number; chars: string[] } {
  const digitsIn = (s: string) => [...s].filter(isDigit).length;
  const left = [...now].filter((c) => !isDigit(c));
  const chars: string[] = [];
  for (const c of [...final].filter((c) => !isDigit(c))) {
    const k = left.indexOf(c);
    if (k >= 0) left.splice(k, 1);
    else chars.push(c);
  }
  return { digits: Math.max(0, digitsIn(final) - digitsIn(now)), chars };
}

/** A count-up (lib/countUp.ts) held at its final width from the first frame: boxed digits, then the ghosts. */
export function CountFixed({ now, final }: { now: string; final: string }) {
  const g = ghostsFor(now, final);
  return (
    <span className="count-fixed">
      {boxDigits(now)}
      {g.digits || g.chars.length ? (
        <span className="count-fixed__ghost" aria-hidden="true">
          {Array.from({ length: g.digits }, (_, i) => (
            <span key={`d${i}`} className="dg" data-c="0" />
          ))}
          {g.chars.map((c, i) => (
            <span key={`c${i}`} className={isSep(c) ? "ds" : undefined} data-c={c} />
          ))}
        </span>
      ) : null}
    </span>
  );
}

export type RollCell =
  /** A character that stays put: a digit that did not change, or ".", ",", "K", "$". */
  | { kind: "still"; char: string }
  /** A digit on the move: `digits` is the strip from top to bottom, and it ends on the new digit. */
  | { kind: "roll"; digits: string[] };

/**
 * The cells of one roll, lined up from the right (so "9.9K" to "10K" keeps the K still). A digit rolls through
 * every digit between the old and the new one, wrapping past 9 or 0 in the direction of the change.
 */
export function rollCells(from: string, to: string, dir: RollDir): RollCell[] {
  const shift = from.length - to.length;
  return [...to].map((char, i) => {
    const old = from[i + shift];
    if (!isDigit(char) || !isDigit(old) || old === char) return { kind: "still", char };
    const step = dir === "up" ? 1 : 9;
    const passed = [old];
    for (let d = Number(old); String(d) !== char; ) {
      d = (d + step) % 10;
      passed.push(String(d));
    }
    // Up: the old digit is on top and the strip slides up. Down: the new digit is on top and the strip slides down.
    return { kind: "roll", digits: dir === "up" ? passed : passed.reverse() };
  });
}

interface Rolling {
  from: string;
  dir: RollDir;
  /** Counts the rolls, so a change in the middle of a roll starts a fresh one. */
  id: number;
}

/**
 * `n` is the real number (it decides up or down) and `text` is how it is written ("26.8K", "$12.40", "99+").
 * A null `n` (no number yet) never rolls. `pop`: when the number goes up it also pops once (a small win, §79);
 * never under reduced motion.
 */
export function Roll({ n, text, pop = false }: { n: number | null | undefined; text: string; pop?: boolean }) {
  const [seen, setSeen] = useState({ n, text });
  const [rolling, setRolling] = useState<Rolling | null>(null);
  const [popping, setPopping] = useState(0);

  if (seen.n !== n || seen.text !== text) {
    setSeen({ n, text });
    const was = seen.n;
    const moved = typeof n === "number" && typeof was === "number" && n !== was && text !== seen.text;
    const calm = prefersReducedMotion();
    setRolling(moved && !calm ? { from: seen.text, dir: n > was ? "up" : "down", id: (rolling?.id ?? 0) + 1 } : null);
    if (pop && moved && !calm && n > was) setPopping((p) => p + 1);
  }

  useEffect(() => {
    if (!rolling) return;
    const done = setTimeout(() => setRolling(null), ROLL_MS + 40);
    return () => clearTimeout(done);
  }, [rolling]);

  useEffect(() => {
    if (!popping) return;
    const done = setTimeout(() => setPopping(0), ROLL_POP_MS);
    return () => clearTimeout(done);
  }, [popping]);

  const popClass = popping ? " roll--pop" : "";
  if (!rolling) return <span className={`roll${popClass}`}>{boxDigits(text)}</span>;

  return (
    <span className={`roll is-rolling${popClass}`} data-roll={rolling.dir}>
      <span className="sr-only">{text}</span>
      <span className="roll__row" aria-hidden="true">
        {rollCells(rolling.from, text, rolling.dir).map((c, i) =>
          c.kind === "still" ? (
            <span key={i} className={isDigit(c.char) ? "dg" : isSep(c.char) ? "ds" : undefined}>
              {c.char}
            </span>
          ) : (
            <span key={`${rolling.id}-${i}`} className="roll__col">
              <span className="roll__strip" style={{ "--roll-end": `${(-100 * (c.digits.length - 1)) / c.digits.length}%` } as CSSProperties}>
                {c.digits.map((d, j) => (
                  <span key={j}>{d}</span>
                ))}
              </span>
            </span>
          ),
        )}
      </span>
    </span>
  );
}

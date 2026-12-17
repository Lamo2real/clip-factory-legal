// The invite email's button opens /welcome#e=<email>&c=<code> (docs/CONTRACTS.md §109). Everything after the # stays on
// this device (a fragment never goes to a server), and it is wiped from the address bar the moment it is read, so the
// code is not left in the history or on a screenshot. Nothing about the person ever goes in a query string.

/** The page the invite email opens. */
export const WELCOME_PATH = "/welcome";

export interface WelcomeLink {
  /** Who the invitation is for ("" when the link had none). */
  email: string;
  /** The one-time code from the email, as it came ("" when the link had none). */
  code: string;
  /** The code percent-decoded, when that differs (a mail app may have encoded it); tried second. */
  altCode: string | null;
}

/** Strips every space and line break, which a copied code often brings along. */
export function cleanCode(text: string): string {
  return text.replace(/\s+/g, "");
}

function decoded(s: string): string | null {
  try {
    const d = decodeURIComponent(s);
    return d === s ? null : d;
  } catch {
    return null;
  }
}

/**
 * Reads `#e=...&c=...`. The email is the part between `e=` and `&c=`, URL-decoded. The code is everything after `&c=`
 * (it may hold characters such as `&` or `#`, so it is never split any further).
 */
export function parseWelcomeHash(hash: string): WelcomeLink {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const at = raw.indexOf("&c=");
  const emailPart = at < 0 ? raw : raw.slice(0, at);
  const codePart = at < 0 ? "" : raw.slice(at + 3);
  const e = /^e=(.*)$/.exec(emailPart);
  const email = e ? (decoded(e[1]!) ?? e[1]!).trim() : "";
  const code = cleanCode(codePart);
  return { email: /^[^\s@]+@[^\s@]+$/.test(email) ? email : "", code, altCode: code ? decoded(code) : null };
}

export function isWelcomePath(pathname: string): boolean {
  return (pathname.replace(/\/+$/, "") || "/") === WELCOME_PATH;
}

let taken: WelcomeLink | null = null;

/**
 * The invite link in the address bar, read once and then removed from it. Asking again (a second render, React's strict
 * mode) gives the same answer from memory.
 */
export function takeWelcomeLink(): WelcomeLink {
  if (taken) return taken;
  taken = typeof location === "undefined" ? { email: "", code: "", altCode: null } : parseWelcomeHash(location.hash);
  if (typeof history !== "undefined" && location.hash) {
    try {
      history.replaceState(history.state, "", WELCOME_PATH);
    } catch {
      /* an address bar that cannot be changed keeps it: nothing else to do */
    }
  }
  return taken;
}

/** Forgets what was read (tests, and the page once the person is in). */
export function forgetWelcomeLink(): void {
  taken = null;
}

// ---------- The new password ----------

export interface PasswordCheck {
  id: "length" | "upper" | "lower" | "number" | "symbol";
  label: string;
  ok: boolean;
}

/** The pool's password rules, one line each, ticked off as the person types (mirrors lib/auth.ts passwordProblem). */
export function passwordChecks(p: string): PasswordCheck[] {
  return [
    { id: "length", label: "12 letters or more", ok: p.length >= 12 },
    { id: "upper", label: "A big letter (A, B, C)", ok: /[A-Z]/.test(p) },
    { id: "lower", label: "A small letter (a, b, c)", ok: /[a-z]/.test(p) },
    { id: "number", label: "A number (1, 2, 3)", ok: /[0-9]/.test(p) },
    { id: "symbol", label: "A sign, like ! or #", ok: /[^A-Za-z0-9]/.test(p) },
  ];
}

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnpqrstuvwxyz";
const DIGITS = "23456789";
const SIGNS = "!#$%*+-=?@";

/** One random pick from `set`, without modulo bias. */
function pick(set: string, rnd: () => number): string {
  return set[rnd() % set.length]!;
}

const cryptoNumber = (): number => {
  const out = new Uint32Array(1);
  // Reject the top sliver of the range so every character is equally likely.
  do crypto.getRandomValues(out);
  while (out[0]! >= 4_294_967_280);
  return out[0]!;
};

/**
 * A strong password nobody has to invent: 16 characters, at least two of every kind, no lookalikes (0 O 1 l I), made
 * with the browser's secure random numbers. `rnd` is only for tests.
 */
export function generatePassword(rnd: () => number = cryptoNumber): string {
  const chars = [pick(UPPER, rnd), pick(UPPER, rnd), pick(LOWER, rnd), pick(LOWER, rnd), pick(DIGITS, rnd), pick(DIGITS, rnd), pick(SIGNS, rnd), pick(SIGNS, rnd)];
  const all = UPPER + LOWER + DIGITS + SIGNS;
  while (chars.length < 16) chars.push(pick(all, rnd));
  // Fisher-Yates, so the kinds are not always in the same places.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rnd() % (i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}

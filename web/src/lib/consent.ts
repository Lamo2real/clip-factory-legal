// The exact words a person agrees to when they sign up (docs/CONTRACTS.md §111). The server keeps the same words per
// version (api signup/consent.py) and refuses a sign-up whose words differ, so what is proven is what was on screen.
// One golden copy, config/signup-consent.json, is compared with both by a test. Change the words only by raising
// CONSENT_VERSION in all three places.

export const CONSENT_VERSION = "2026-12-18.1";
/** The headline above the box. */
export const CONSENT_STATEMENT = "Clip Factory is free. The price: you get my emails.";
/** The label of the box. It is never ticked for the person. */
export const CONSENT_CHECKBOX = "Yes, send me emails";
/** Everything shown, as one string: this is what is stored as proof and hashed. */
export const CONSENT_TEXT = `${CONSENT_STATEMENT}\n${CONSENT_CHECKBOX}`;
/** sha256 (lowercase hex) of CONSENT_TEXT as UTF-8. A test recomputes it. */
export const CONSENT_HASH = "90570afabd27b47305b96fbafcf07a31c352bc41d9a095db3c06ec6dac209241";

/** What goes to Cognito as the sign-up's client metadata (read by the PreSignUp check) and to POST /me/list/join. */
export function consentProof(): { consent: "yes"; version: string; textHash: string } {
  return { consent: "yes", version: CONSENT_VERSION, textHash: CONSENT_HASH };
}

/** The "More details" fold: plain facts, shown at sign-up and again on the paused screen. */
export const CONSENT_DETAILS: readonly string[] = [
  "You get emails from the owner of Clip Factory: news, tips and offers about Clip Factory.",
  "Not many. Usually a few a month.",
  "Every email has an Unsubscribe link. One tap and it stops at once.",
  "If you unsubscribe, Clip Factory pauses for you, because the emails are how it is paid for. Your clips and settings stay. Join the list again and it all comes back.",
];

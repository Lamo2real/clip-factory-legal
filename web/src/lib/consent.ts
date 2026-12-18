// The exact words a person agrees to when they sign up (docs/CONTRACTS.md §112). The server keeps the same words per
// version (api signup/consent.py) and refuses a sign-up whose words differ, so what is proven is what was on screen.
// One golden copy, config/signup-consent.json, is compared with both by a test. Change the words only by raising
// CONSENT_VERSION in all three places.

export const CONSENT_VERSION = "2026-12-18.1";
/** The four lines shown, in order. They equal the server's PARTS and config/signup-consent.json. */
export const CONSENT_PARTS = {
  headline: "Clip Factory is free.",
  price: "The price: you get my emails.",
  checkbox: "Yes, send me emails",
  terms: "I can unsubscribe with one tap in any email. Then Clip Factory pauses for me until I join the list again. My clips and settings are kept.",
} as const;
export const CONSENT_CHECKBOX = CONSENT_PARTS.checkbox;
/** Everything shown, as one string: this is what is stored as proof and hashed. */
export const CONSENT_TEXT = [CONSENT_PARTS.headline, CONSENT_PARTS.price, CONSENT_PARTS.checkbox, CONSENT_PARTS.terms].join("\n");
/** sha256 (lowercase hex) of CONSENT_TEXT as UTF-8. A test recomputes it. */
export const CONSENT_HASH = "fbe4ea680137b44eae754d4d03eacd2cd6cace38683fdcd33cdbe841f9a0a93f";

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

// Sign-in with our own glass screen, straight against the Cognito user pool (no hosted UI). Amplify v6 does the
// SRP exchange (the password itself never leaves the device), the first-login "choose a password" step and token
// refresh. Access tokens live 15 minutes; the refresh token lives 30 days and rotates on every refresh, so an owner
// who uses the app stays signed in (docs/CONTRACTS.md §3).
import { networkError } from "../api/errors.ts";
import { config, isMock } from "./config.ts";

export type SignInStep = { kind: "done" } | { kind: "new_password" };

export interface AuthClient {
  /** The signed-in owner's email, or null when nobody is signed in on this device. */
  currentUser(): Promise<{ email: string } | null>;
  /**
   * True when this device holds a sign-in (a stored refresh token), read from storage without any network, so the
   * app can open at once (§72). Whether it still works is learnt from the first call: a 401 shows Sign in again.
   */
  signedInHere(): boolean;
  signIn(email: string, password: string): Promise<SignInStep>;
  /** First sign-in: replace the temporary password from the invitation email. */
  setNewPassword(password: string): Promise<SignInStep>;
  /** A valid access token (refreshed when needed, or always with fresh=true), or null: sign in again. */
  accessToken(fresh?: boolean): Promise<string | null>;
  signOut(): Promise<void>;
  /**
   * Self sign-up (docs/CONTRACTS.md §112). Cognito emails a 6-digit code. `proof` goes along as the sign-up's client
   * metadata: the server's PreSignUp check refuses a sign-up without the exact words that were shown.
   */
  signUp(email: string, password: string, proof: ConsentProof): Promise<void>;
  /** The 6-digit code from the email. */
  confirmSignUp(email: string, code: string): Promise<void>;
  /** A new code, by email. */
  resendCode(email: string): Promise<void>;
}

export interface ConsentProof {
  consent: "yes";
  version: string;
  textHash: string;
}

/** Plain words for Cognito's errors. Never the raw message (it can name the user pool). */
export function authProblem(e: unknown): string {
  const name = (e as { name?: string } | null)?.name ?? "";
  switch (name) {
    case "NotAuthorizedException":
    case "UserNotFoundException":
      return "That email or password is not right. Check both and try again.";
    case "InvalidPasswordException":
    case "InvalidParameterException":
      return "That password does not meet the rules below.";
    case "LimitExceededException":
    case "TooManyRequestsException":
    case "TooManyFailedAttemptsException":
      return "Too many tries. Wait a few minutes, then try again.";
    case "PasswordResetRequiredException":
      return "Your password has to be reset. Use the new invitation in your email.";
    default:
      return "Signing in did not work. Check your connection and try again.";
  }
}

/** Why the server turned a sign-up away, read from the codes inside Cognito's PreSignUp refusal (§112). */
export type SignUpRefusal = "full" | "closed" | "no_consent";

export function signUpRefusal(e: unknown): SignUpRefusal | null {
  const message = (e as { message?: unknown } | null)?.message;
  if (typeof message !== "string") return null;
  if (message.includes("SIGNUP_FULL")) return "full";
  if (message.includes("SIGNUP_CLOSED")) return "closed";
  if (message.includes("SIGNUP_NO_CONSENT")) return "no_consent";
  return null;
}

/** Plain words for a failed sign-up. Never the raw message. */
export function signUpProblem(e: unknown): string {
  const name = (e as { name?: string } | null)?.name ?? "";
  if (signUpRefusal(e) === "no_consent") return "Tick the box to sign up.";
  switch (name) {
    case "UsernameExistsException":
      return "That email already has an account. Tap Sign in instead.";
    case "InvalidPasswordException":
    case "InvalidParameterException":
      return "That email or password does not work. Check the rules below.";
    case "LimitExceededException":
    case "TooManyRequestsException":
    case "TooManyFailedAttemptsException":
      return "Too many tries. Wait a few minutes, then try again.";
    default:
      return "Signing up did not work. Check your connection and try again.";
  }
}

/** Plain words for a failed code. */
export function codeProblem(e: unknown): string {
  const name = (e as { name?: string } | null)?.name ?? "";
  switch (name) {
    case "CodeMismatchException":
      return "That code is not right. Check the newest email.";
    case "ExpiredCodeException":
      return "That code is old. Tap Send a new code.";
    case "LimitExceededException":
    case "TooManyRequestsException":
    case "TooManyFailedAttemptsException":
      return "Too many tries. Wait a few minutes, then try again.";
    case "NotAuthorizedException":
      return "That email is already confirmed. Tap Sign in.";
    default:
      return "That did not work. Check your connection and try again.";
  }
}

/** Cognito errors that mean the stored sign-in is really gone (Amplify clears the tokens for these). */
const SESSION_GONE = [
  "NotAuthorizedException",
  "TokenRevokedException",
  "UserNotFoundException",
  "PasswordResetRequiredException",
  "UserNotConfirmedException",
  "RefreshTokenReuseException",
  "UserUnAuthenticatedException",
];

/**
 * True when a refresh failed because the sign-in ended, false for network, throttling and service errors.
 * Those keep the stored refresh token, so the app must not treat them as "signed out" (docs/CONTRACTS.md §3).
 */
export function sessionGone(e: unknown): boolean {
  const name = (e as { name?: unknown } | null)?.name;
  return typeof name === "string" && SESSION_GONE.some((n) => name.startsWith(n));
}

/** The first-login challenge is no longer usable (Cognito's 3-minute Session ran out, or the page lost it). */
export function challengeExpired(e: unknown): boolean {
  const err = e as { name?: unknown; message?: unknown } | null;
  const name = typeof err?.name === "string" ? err.name : "";
  const message = typeof err?.message === "string" ? err.message : "";
  return (
    name === "SignInException" ||
    name === "NotAuthorizedException" ||
    name === "ExpiredCodeException" ||
    /session (is )?expired|invalid session/i.test(message)
  );
}

/** Cognito says a paused (disabled) person "is disabled" under a NotAuthorizedException (§109). */
export function accountPaused(e: unknown): boolean {
  const message = (e as { message?: unknown } | null)?.message;
  return typeof message === "string" && /disabled/i.test(message);
}

export const OLD_CODE = "That code is old. Open the newest invite email.";
export const PAUSED_NOTE = "Your account is paused for now.";

/** Plain words for a failed first sign-in from an invite (the welcome page). Never the raw message. */
export function inviteProblem(e: unknown): string {
  if (accountPaused(e)) return PAUSED_NOTE;
  const name = (e as { name?: string } | null)?.name ?? "";
  if (name === "NotAuthorizedException" || name === "UserNotFoundException") return OLD_CODE;
  return authProblem(e);
}

/**
 * The invite's first sign-in (§109.6): the email and the one-time code from the invitation, which Cognito treats as the
 * temporary password. A code that was percent-encoded on the way (`altCode`) is tried when the first one is refused.
 * The existing signIn stays as it is; this only adds the second try.
 */
export async function signInInvite(email: string, code: string, altCode: string | null = null): Promise<SignInStep> {
  try {
    return await auth().signIn(email, code);
  } catch (e) {
    if (altCode && altCode !== code && !accountPaused(e) && (e as { name?: string } | null)?.name === "NotAuthorizedException") return auth().signIn(email, altCode);
    throw e;
  }
}

export const CHALLENGE_EXPIRED = "That took too long. Sign in again with the password from your invitation.";

export const PASSWORD_RULES = "At least 12 characters, with an uppercase letter, a lowercase letter, a number and a symbol.";

/** The first rule a new password breaks, or null. Mirrors the user pool's password policy. */
export function passwordProblem(p: string): string | null {
  if (p.length < 12) return "Use at least 12 characters.";
  if (!/[a-z]/.test(p)) return "Add a lowercase letter.";
  if (!/[A-Z]/.test(p)) return "Add an uppercase letter.";
  if (!/[0-9]/.test(p)) return "Add a number.";
  if (!/[^A-Za-z0-9]/.test(p)) return "Add a symbol, like ! or #.";
  return null;
}

type AmplifyAuth = typeof import("aws-amplify/auth");

function amplifyClient(): AuthClient {
  let ready: Promise<AmplifyAuth> | null = null;
  // Amplify is loaded on first use so the sign-in screen paints before the library arrives.
  const auth = () =>
    (ready ??= (async () => {
      const [{ Amplify }, mod] = await Promise.all([import("aws-amplify"), import("aws-amplify/auth")]);
      const c = config();
      // Amplify's default token store is localStorage, so the refresh token survives closing the app.
      Amplify.configure({ Auth: { Cognito: { userPoolId: c.userPoolId, userPoolClientId: c.userPoolClientId } } });
      return mod;
    })());

  const step = (out: Awaited<ReturnType<AmplifyAuth["signIn"]>>): SignInStep => {
    if (out.isSignedIn || out.nextStep.signInStep === "DONE") return { kind: "done" };
    if (out.nextStep.signInStep === "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED") return { kind: "new_password" };
    throw Object.assign(new Error(`unsupported sign-in step ${out.nextStep.signInStep}`), { name: "UnsupportedStep" });
  };

  return {
    signedInHere() {
      try {
        // Amplify v6 keeps Cognito's tokens in localStorage under these keys.
        const base = `CognitoIdentityServiceProvider.${config().userPoolClientId}`;
        const user = localStorage.getItem(`${base}.LastAuthUser`);
        return !!user && !!localStorage.getItem(`${base}.${user}.refreshToken`);
      } catch {
        return false;
      }
    },
    async currentUser() {
      try {
        const a = await auth();
        const s = await a.fetchAuthSession();
        if (!s.tokens?.accessToken) return null;
        const email = s.tokens.idToken?.payload.email;
        return { email: typeof email === "string" ? email : "" };
      } catch (e) {
        // Offline or a Cognito hiccup: the refresh token is still stored, so this is not "signed out".
        if (sessionGone(e)) return null;
        throw e;
      }
    },
    async signIn(email, password) {
      const a = await auth();
      // A half-finished earlier attempt must not get in the way.
      await a.signOut().catch(() => undefined);
      return step(
        await a.signIn({
          username: email.trim().toLowerCase(),
          password,
          options: { authFlowType: "USER_SRP_AUTH" },
        }),
      );
    },
    async setNewPassword(password) {
      return step(await (await auth()).confirmSignIn({ challengeResponse: password }));
    },
    async accessToken(fresh = false) {
      try {
        const s = await (await auth()).fetchAuthSession({ forceRefresh: fresh });
        return s.tokens?.accessToken?.toString() ?? null;
      } catch (e) {
        if (sessionGone(e)) return null;
        // A failed refresh because of the network or the service: report it as such, never as a sign-out.
        throw networkError();
      }
    },
    async signOut() {
      await (await auth()).signOut().catch(() => undefined);
    },
    async signUp(email, password, proof) {
      const a = await auth();
      await a.signUp({
        username: email.trim().toLowerCase(),
        password,
        // No autoSignIn: the screen signs in itself once the code is confirmed (the client allows SRP only).
        options: { userAttributes: { email: email.trim().toLowerCase() }, clientMetadata: { ...proof } },
      });
    },
    async confirmSignUp(email, code) {
      await (await auth()).confirmSignUp({ username: email.trim().toLowerCase(), confirmationCode: code.replace(/\s+/g, "") });
    },
    async resendCode(email) {
      await (await auth()).resendSignUpCode({ username: email.trim().toLowerCase() });
    },
  };
}

/** Mock mode: a fake owner who is signed in unless the session says otherwise (tests use this). */
function mockClient(): AuthClient {
  const KEY = "cf.mockSignedOut";
  const signedOut = () => {
    try {
      return sessionStorage.getItem(KEY) === "1";
    } catch {
      return false;
    }
  };
  const set = (out: boolean) => {
    try {
      if (out) sessionStorage.setItem(KEY, "1");
      else sessionStorage.removeItem(KEY);
    } catch {
      /* private mode */
    }
  };
  // When the first-login challenge started; like Cognito's Session it is only good for 3 minutes.
  let pendingNew: number | null = null;
  return {
    signedInHere() {
      return !signedOut();
    },
    async currentUser() {
      return signedOut() ? null : { email: "owner@example.com" };
    },
    async signIn(email, password) {
      await new Promise((r) => setTimeout(r, 400));
      pendingNew = null;
      if (password === "wrong") throw Object.assign(new Error("bad"), { name: "NotAuthorizedException" });
      // A paused person (§109): Cognito says "User is disabled." under NotAuthorizedException.
      if (email.startsWith("paused")) throw Object.assign(new Error("User is disabled."), { name: "NotAuthorizedException" });
      if (email.startsWith("new")) {
        pendingNew = Date.now();
        return { kind: "new_password" };
      }
      set(false);
      return { kind: "done" };
    },
    async setNewPassword() {
      await new Promise((r) => setTimeout(r, 400));
      if (pendingNew === null || Date.now() - pendingNew > 180_000)
        throw Object.assign(new Error("Invalid session for the user, session is expired."), { name: "NotAuthorizedException" });
      pendingNew = null;
      set(false);
      return { kind: "done" };
    },
    async accessToken() {
      return signedOut() ? null : "mock-token";
    },
    async signOut() {
      set(true);
    },
    // Sign-up in mock mode: "full…" and "closed…" emails are turned away, a code of 123456 works, anything else is wrong.
    async signUp(email, _password, proof) {
      await new Promise((r) => setTimeout(r, 400));
      if (proof.consent !== "yes") throw Object.assign(new Error("PreSignUp failed with error SIGNUP_NO_CONSENT."), { name: "UserLambdaValidationException" });
      if (email.startsWith("full")) throw Object.assign(new Error("PreSignUp failed with error SIGNUP_FULL."), { name: "UserLambdaValidationException" });
      if (email.startsWith("closed")) throw Object.assign(new Error("PreSignUp failed with error SIGNUP_CLOSED."), { name: "UserLambdaValidationException" });
      if (email.startsWith("owner") || email.startsWith("maya")) throw Object.assign(new Error("exists"), { name: "UsernameExistsException" });
    },
    async confirmSignUp(_email, code) {
      await new Promise((r) => setTimeout(r, 400));
      if (code.replace(/\s+/g, "") !== "123456") throw Object.assign(new Error("mismatch"), { name: "CodeMismatchException" });
    },
    async resendCode() {
      await new Promise((r) => setTimeout(r, 300));
    },
  };
}

let client: AuthClient | null = null;

export function auth(): AuthClient {
  return (client ??= isMock ? mockClient() : amplifyClient());
}

/** Lets the app react when a call finds the sign-in gone (refresh token expired or revoked). */
const listeners = new Set<() => void>();
export function onSignedOut(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function announceSignedOut() {
  for (const fn of listeners) fn();
}

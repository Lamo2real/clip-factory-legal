// Try again on a stuck post, one way on every screen (the Dashboard's Needs you and a video's Review page): the same
// account question (§45.34), the same still-stuck check and the same sentences.
import { friendlyMessage } from "../api/errors.ts";
import { storiesApi } from "../api/client.ts";
import type { ErrorAccount, Platform, PublishingJob, SocialAccount } from "../api/types.ts";
import { accountOf, isConflict } from "./words.ts";

/**
 * True when a publishing 409 is about the account (it now sends to another one, or Clips Funded cannot tell it from
 * Clip Factory's own): the server's sentence names the account, so the owner is asked before it is sent there. Every
 * other 409 (already retried, not stuck, the story changed) is only shown.
 */
export function accountQuestion(sentence: string, account: SocialAccount): boolean {
  const names = [account.accountName, account.handle, account.externalAccountId].filter((n): n is string => !!n && n.length > 1);
  return names.some((n) => sentence.includes(n)) || /different account|cannot tell if/i.test(sentence);
}

/**
 * What a Try again that came back still stuck says: the post's own sentence (it names the fix, Social accounts), or
 * `fallback`; null when it is on its way again.
 */
export function stillStuck(job: { publishingStatus: string; error?: string | undefined }, fallback = "It is still stuck. Tap Open to see what to fix, then tap Try again."): string | null {
  if (job.publishingStatus !== "needs_attention" && job.publishingStatus !== "failed") return null;
  return job.error?.trim() || fallback;
}

export type RetryOutcome =
  /** sent again (or waiting for the Mac again): the post as it is now */
  | { kind: "sent"; job: PublishingJob }
  /** the API would send to another account than before: ask the owner first */
  | { kind: "ask"; account: ErrorAccount; message: string }
  | { kind: "error"; message: string };

/**
 * Sends a stuck post again. A Mac post (§47.10) waits for the Mac again; any other post is sent again. With
 * `confirmAccount` the owner said yes to that account.
 */
export async function retryPost(
  ws: string,
  post: { publishingJobId: string; platform?: Platform | null | undefined; mac: boolean },
  { confirmAccount, notOnTikTok }: { confirmAccount?: string | undefined; notOnTikTok?: boolean | undefined } = {},
): Promise<RetryOutcome> {
  try {
    const macBody = { ...(notOnTikTok ? { notOnTikTok: true as const } : {}), ...(confirmAccount ? { confirmAccount } : {}) };
    const job = post.mac
      ? await (Object.keys(macBody).length ? storiesApi().macRetry(ws, post.publishingJobId, macBody) : storiesApi().macRetry(ws, post.publishingJobId))
      : await storiesApi().retryPublishing(ws, post.publishingJobId, confirmAccount ? { confirmAccount } : undefined);
    return { kind: "sent", job };
  } catch (e) {
    const message = friendlyMessage(e);
    // The API names the account it would send to now (error.account, §45.34).
    const named = accountOf(e);
    if (named && named.externalAccountId !== confirmAccount) return { kind: "ask", account: named, message };
    // An answer without the account: the account is read here, and asked about only when the sentence names it.
    if (isConflict(e) && !confirmAccount && post.platform) {
      const account = await storiesApi()
        .social(ws)
        .then(({ accounts }) => accounts.find((a) => a.platform === post.platform))
        .catch(() => undefined);
      if (account && account.connectionStatus === "connected" && account.externalAccountId && accountQuestion(message, account))
        return { kind: "ask", account: { externalAccountId: account.externalAccountId, accountName: account.accountName, handle: account.handle }, message };
    }
    return { kind: "error", message };
  }
}

import { announceSignedOut, type AuthClient } from "../lib/auth.ts";
import { announceListPaused } from "../lib/listPause.ts";
import { ApiError, errorFromResponse, networkError } from "./errors.ts";
import { bankError } from "../getpaid/bank.ts";
import type {
  Account,
  Api,
  AutoPostStatus,
  AutoRun,
  BankView,
  Campaign,
  CampaignSummary,
  Captions,
  ClipFit,
  CrConnection,
  CrSubmission,
  Clip,
  ClipFile,
  ClipPerformance,
  NumbersView,
  Job,
  JobDeleted,
  MailCampaign,
  MailStep,
  MyList,
  SignupConfig,
  KeyCheck,
  Finder,
  Follow,
  Lesson,
  Logo,
  RefVideo,
  MacHelper,
  MacSendResult,
  MacUploadParts,
  PlatformSetup,
  Person,
  Reviews,
  Post,
  PushDevice,
  RefreshResult,
  Settings,
  SimilarClip,
  Skill,
  TikTokMacStatus,
  SkillDetail,
  TikTokCreator,
  WaitingClips,
  WaitingSent,
  TikTokMarked,
  WeekView,
} from "./types.ts";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface Deps {
  baseUrl: string;
  auth: Pick<AuthClient, "accessToken">;
  fetcher?: typeof fetch;
}

/** The contract's HTTP API (docs/CONTRACTS.md §5) with the owner's access token on every call. */
export function httpApi({ baseUrl, auth, fetcher = (...a) => fetch(...a) }: Deps): Api {
  async function send(method: Method, path: string, token: string | null, body?: unknown, keep = false): Promise<Response> {
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    const json = body === undefined ? undefined : JSON.stringify(body);
    try {
      return await fetcher(`${baseUrl}/v1${path}`, {
        method,
        headers,
        body: json,
        cache: "no-store",
        // Small changes (a caption edit saved as the app closes) must still reach the server after the page goes.
        // So must a delete sent as its Undo runs out while the page closes (§34.5).
        ...((method === "PATCH" || keep) && (json?.length ?? 0) < 60_000 ? { keepalive: true } : {}),
      });
    } catch {
      throw networkError();
    }
  }

  /**
   * One call: the owner's token, one forced refresh on a 401 (it may have expired between Amplify's check and the
   * request), a 204 as undefined, and a refusal as `toError` shapes it (a 401 that is still a 401 signs him out).
   */
  async function request<T>(
    method: Method,
    path: string,
    body: unknown,
    keep: boolean,
    toError: (status: number, body: unknown) => ApiError,
  ): Promise<T> {
    let res = await send(method, path, await auth.accessToken(), body, keep);
    if (res.status === 401) {
      const fresh = await auth.accessToken(true);
      if (fresh) res = await send(method, path, fresh, body, keep);
    }
    if (res.status === 204) return undefined as T;
    const parsed: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const err = toError(res.status, parsed);
      if (err.status === 401) announceSignedOut();
      // Left the owner's email list (§112): the app shows its kind screen, whichever call found out first.
      if (err.code === "list_paused") announceListPaused();
      throw err;
    }
    if (parsed === null) throw new ApiError(res.status, "internal", "The server sent an empty answer. Try again.");
    return parsed as T;
  }

  const call = <T>(method: Method, path: string, body?: unknown, keep = false) => request<T>(method, path, body, keep, errorFromResponse);

  /**
   * Your bank's routes (§40.5.10): like `call`, but a refusal keeps the bank's own code (`no_country`,
   * `country_not_linked`, `rate_limited`, …) and `retryAt`, which the screens need. A 202 answers with the view.
   */
  const bankCall = <T>(method: Method, path: string, body?: unknown, keep = false) => request<T>(method, path, body, keep, bankError);

  /** A call that needs no sign-in (sign-up status, the unsubscribe link): no token, and a refusal never signs anyone out. */
  async function publicCall<T>(method: Method, path: string, body?: unknown): Promise<T> {
    const res = await send(method, path, null, body);
    const parsed: unknown = await res.json().catch(() => null);
    if (!res.ok) throw errorFromResponse(res.status, parsed);
    if (parsed === null) throw new ApiError(res.status, "internal", "The server sent an empty answer. Try again.");
    return parsed as T;
  }

  const q = (params: Record<string, string | number | null | undefined>) => {
    const s = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
    const str = s.toString();
    return str ? `?${str}` : "";
  };
  const id = encodeURIComponent;

  return {
    health: () => call("GET", "/health"),
    me: () => call("GET", "/me"),
    createUpload: (body) => call("POST", "/uploads", body),
    createJob: async (body) => (await call<{ job: Job }>("POST", "/jobs", body)).job,
    listJobs: (query = {}) => call("GET", `/jobs${q({ limit: query.limit, cursor: query.cursor })}`),
    getJob: (jobId) => call("GET", `/jobs/${id(jobId)}`),
    cancelJob: async (jobId) => (await call<{ job: Job }>("POST", `/jobs/${id(jobId)}/cancel`)).job,
    retryJob: async (jobId) => (await call<{ job: Job }>("POST", `/jobs/${id(jobId)}/retry`)).job,
    macProgress: async (jobId, body) => (await call<{ job: Job }>("POST", `/jobs/${id(jobId)}/mac-progress`, body)).job,
    macSourceUpload: (jobId, body) => call<MacUploadParts>("POST", `/jobs/${id(jobId)}/source-upload`, body),
    macSourceComplete: async (jobId, body) =>
      (await call<{ job: Job }>("POST", `/jobs/${id(jobId)}/source-upload/complete`, body)).job,
    deleteJob: (jobId, clips = "keep") => call("DELETE", `/jobs/${id(jobId)}${q({ clips })}`, undefined, true),
    deleteJobs: async (jobIds, clips = "keep") =>
      (await call<{ results: JobDeleted[] }>("POST", "/jobs/delete", { jobIds, clips }, true)).results,
    listClips: async (query = {}) =>
      (await call<{ clips: Clip[] }>("GET", `/clips${q({ status: query.status, jobId: query.jobId })}`)).clips,
    getClip: async (clipId) => (await call<{ clip: Clip }>("GET", `/clips/${id(clipId)}`)).clip,
    updateClip: async (clipId, captions) =>
      (await call<{ clip: Clip }>("PATCH", `/clips/${id(clipId)}`, { captions })).clip,
    confirmClip: (clipId, captions, tiktok, platforms, options, tiktokMac) =>
      call("POST", `/clips/${id(clipId)}/confirm`, {
        ...(captions ? { captions } : {}),
        ...(tiktok ? { tiktok } : {}),
        ...(tiktok && tiktokMac ? { tiktokMac: true } : {}),
        ...(platforms ? { platforms } : {}),
        ...(options && Object.keys(options).length ? { options } : {}),
        // keepalive: an Upload whose Undo runs out as the page closes still reaches the server (§94).
      }, true),
    declineClip: async (clipId) => (await call<{ clip: Clip }>("POST", `/clips/${id(clipId)}/decline`)).clip,
    deleteClip: (clipId) => call<void>("DELETE", `/clips/${id(clipId)}`, undefined, true),
    holdClip: async (clipId) => (await call<{ clip: Clip }>("POST", `/clips/${id(clipId)}/hold`)).clip,
    unholdClip: async (clipId) => {
      await call<void>("DELETE", `/clips/${id(clipId)}/hold`);
    },
    clipFile: (clipId) => call<ClipFile>("GET", `/clips/${id(clipId)}/file`),
    markTikTokPosted: (clipId, link, since, noLink) =>
      call<TikTokMarked>("POST", `/clips/${id(clipId)}/tiktok/posted`, {
        ...(link ? { link } : {}),
        ...(since ? { since } : {}),
        ...(noLink === true ? { noLink: true } : {}),
      }),
    undoTikTokPosted: (clipId) => call<TikTokMarked>("DELETE", `/clips/${id(clipId)}/tiktok/posted`),
    listSkills: async () => (await call<{ skills: Skill[] }>("GET", "/skills")).skills,
    getSkill: (skillId) => call<SkillDetail>("GET", `/skills/${id(skillId)}`),
    writeSkill: async (form) => (await call<{ skill: Skill }>("POST", "/skills", form)).skill,
    updateSkill: async (skillId, body) => (await call<{ skill: Skill }>("PUT", `/skills/${id(skillId)}`, body)).skill,
    createSkillUpload: (filename, skillId) =>
      call("POST", "/skills/uploads", skillId ? { filename, skillId } : { filename }),
    createSkill: async (body) => (await call<{ skill: Skill }>("POST", "/skills", body)).skill,
    skillSection: (skillId, body) => call("POST", `/skills/${id(skillId)}/sections`, body),
    deleteSkill: (skillId) => call("DELETE", `/skills/${id(skillId)}`),
    getSettings: async () => (await call<{ settings: Settings }>("GET", "/settings")).settings,
    putSettings: async (patch) => (await call<{ settings: Settings }>("PUT", "/settings", patch)).settings,
    pushKey: async () => (await call<{ publicKey: string }>("GET", "/push/key")).publicKey,
    listPushDevices: async () => (await call<{ devices: PushDevice[] }>("GET", "/push/devices")).devices,
    savePushDevice: async (deviceId, body) =>
      (await call<{ device: PushDevice }>("PUT", `/push/devices/${encodeURIComponent(deviceId)}`, body)).device,
    deletePushDevice: (deviceId) => call<void>("DELETE", `/push/devices/${encodeURIComponent(deviceId)}`),
    sendTestPush: (deviceId) => call<{ sent: number; devices: number }>("POST", "/push/test", deviceId ? { deviceId } : {}),
    createCookiesUpload: (filename) => call("POST", "/settings/cookies", { filename }),
    deleteCookies: () => call("DELETE", "/settings/cookies"),
    listAccounts: async () => (await call<{ accounts: Account[] }>("GET", "/accounts")).accounts,
    connectAccount: (platform, grant) => call("POST", `/accounts/${id(platform)}/connect`, grant ? { grant } : undefined),
    chooseAccount: async (platform, accountId) =>
      (await call<{ setup: PlatformSetup }>("POST", `/accounts/${id(platform)}/choose`, { accountId })).setup,
    disconnectAccount: (platform) => call("DELETE", `/accounts/${id(platform)}`),
    tiktokCreatorInfo: async () => (await call<{ creator: TikTokCreator }>("GET", "/accounts/tiktok/creator-info")).creator,
    getSetup: () => call("GET", "/setup"),
    getPlatformSetup: async (platform) => (await call<{ setup: PlatformSetup }>("GET", `/setup/${id(platform)}`)).setup,
    setSetupStep: async (platform, step, done) =>
      (await call<{ setup: PlatformSetup }>("PATCH", `/setup/${id(platform)}`, { step, done })).setup,
    setReviewState: async (state) =>
      (await call<{ setup: PlatformSetup }>("PATCH", "/setup/tiktok", { gate: "app_review", state })).setup,
    setKeysMode: async (platform, keysMode) =>
      (await call<{ setup: PlatformSetup }>("PATCH", `/setup/${id(platform)}`, { keysMode })).setup,
    saveSetupKeys: async (platform, keys) =>
      (await call<{ setup: PlatformSetup }>("PUT", `/setup/${id(platform)}/keys`, keys)).setup,
    deleteSetupKeys: (platform) => call("DELETE", `/setup/${id(platform)}/keys`),
    checkSetup: (platform) => call<{ check: KeyCheck; setup: PlatformSetup }>("POST", `/setup/${id(platform)}/check`),
    waitingClips: (platform) => call<WaitingClips>("GET", `/setup/${id(platform)}/waiting`),
    postWaitingClips: (platform, account) => call<WaitingSent>("POST", `/setup/${id(platform)}/waiting`, { account }),
    uploadVerificationFile: async (filename, content) =>
      (await call<{ setup: PlatformSetup }>("POST", "/setup/tiktok/verification-file", { filename, content })).setup,
    deleteVerificationFile: (filename) => call("DELETE", `/setup/tiktok/verification-file/${id(filename)}`),
    listPosts: async (clipId) => (await call<{ posts: Post[] }>("GET", `/posts${q({ clipId })}`)).posts,
    insights: () => call("GET", "/insights"),
    recentViews: () => call("GET", "/insights/recent"),
    listLessons: () => call("GET", "/lessons"),
    setLessonStatus: async (lessonId, to) => (await call<{ lesson: Lesson }>("PATCH", `/lessons/${id(lessonId)}`, { status: to })).lesson,
    deleteLesson: (lessonId) => call("DELETE", `/lessons/${id(lessonId)}`),
    similarClips: async (clipId) =>
      (await call<{ clips: SimilarClip[] }>("GET", `/clips/${id(clipId)}/similar`)).clips ?? [],
    getNumbers: async () => (await call<{ numbers: NumbersView }>("GET", "/numbers")).numbers,
    clipPerformance: (clipId) => call<ClipPerformance>("GET", `/clips/${id(clipId)}/performance`),
    refreshStats: async (clipId, platforms) =>
      (await call<{ platforms: RefreshResult[] }>("POST", `/clips/${id(clipId)}/stats/refresh`, platforms ? { platforms } : {}))
        .platforms,
    getMoney: () => call("GET", "/money"),
    refreshMoney: () => call("POST", "/money/refresh"),
    seenMoney: (key) => call("POST", "/money/seen", { key }),
    setMoneyCountry: (country) => call("PUT", "/money/country", { country }),
    getMoneySummary: (platforms, chart) => call("GET", `/money/summary${q({ platforms: platforms.join(","), chart })}`),
    getMoneyClips: (query) =>
      call(
        "GET",
        `/money/clips${q({ platforms: query.platforms.join(","), period: query.period, sort: query.sort, cursor: query.cursor, limit: query.limit })}`,
      ),
    getFollowers: () => call("GET", "/followers"),
    getStats: (days) => call("GET", `/stats${q({ days })}`),
    getPeopleNumbers: () => call("GET", "/stats/people"),
    listViral: () => call("GET", "/viral"),
    makeViral: (clipId) => call("POST", `/viral/${id(clipId)}/make`),
    signupStatus: () => publicCall("GET", "/signup/status"),
    // The server's names differ a little from the screens' (api routes/signup_public.py, routes/me.py, routes/mail.py):
    // these adapters are the one place that knows both.
    getSignupConfig: async () => {
      const r = await call<SignupConfig>("GET", "/signup/settings");
      return { open: r.open, dailyCap: r.dailyCap, jobLimit: r.jobLimit, usedToday: r.usedToday };
    },
    putSignupConfig: async (body) => {
      const r = await call<SignupConfig>("PUT", "/signup/settings", body);
      return { open: r.open, dailyCap: r.dailyCap, jobLimit: r.jobLimit, usedToday: r.usedToday };
    },
    getUnsub: async (token) => {
      const r = await publicCall<{ valid: boolean; state?: string }>("GET", `/unsub/${id(token)}`);
      return {
        valid: r.valid,
        state: r.state === "left" ? "unsubscribed" : r.state === "subscribed" ? "subscribed" : undefined,
        test: r.state === "test" || undefined,
      };
    },
    // The one-click form body of RFC 8058, the same a mail app sends. The server ignores the body: the link is the request.
    unsubscribe: async (token) => {
      await publicCall("POST", `/unsub/${id(token)}`, { "List-Unsubscribe": "One-Click" });
      return { state: "unsubscribed" as const };
    },
    getMyList: async () => {
      const r = await call<{ state: string; consent?: { at?: string; version?: string } | null }>("GET", "/me/list");
      return {
        state: r.state === "left" ? "unsubscribed" : r.state === "subscribed" ? "subscribed" : "none",
        consentAt: r.consent?.at,
        consentVersion: r.consent?.version,
      } as MyList;
    },
    joinList: async (proof) => {
      await call("POST", "/me/list/join", proof);
      return { state: "subscribed" } as MyList;
    },
    joinSelf: () => call("POST", "/me/join", {}),
    mailStatus: async () => {
      const r = await call<{
        ready: boolean;
        records: { type: string; name: string; value: string }[];
        steps: { id: string; done: boolean; title: string; detail: string }[];
        productionText: string;
        supportUrl: string;
        subscribed: number;
      }>("GET", "/mail/status");
      const steps: MailStep[] = r.steps.map((st) => ({
        id: (st.id === "production" ? "access" : st.id) as MailStep["id"],
        title: st.title,
        text: st.detail,
        done: st.done,
        records: st.id === "dns" ? r.records : undefined,
        copyText: st.id === "production" ? r.productionText : undefined,
        link: st.id === "production" ? r.supportUrl : undefined,
      }));
      return { ready: r.ready, steps, subscribers: r.subscribed };
    },
    getMailSettings: async () => {
      const r = await call<{ settings: { fromName: string; replyTo: string; address: string } }>("GET", "/mail/settings");
      return { senderName: r.settings.fromName, replyTo: r.settings.replyTo, postalAddress: r.settings.address };
    },
    putMailSettings: async (body) => {
      const r = await call<{ settings: { fromName: string; replyTo: string; address: string } }>("PUT", "/mail/settings", {
        ...(body.senderName !== undefined ? { fromName: body.senderName } : {}),
        ...(body.replyTo !== undefined ? { replyTo: body.replyTo } : {}),
        ...(body.postalAddress !== undefined ? { address: body.postalAddress } : {}),
      });
      return { senderName: r.settings.fromName, replyTo: r.settings.replyTo, postalAddress: r.settings.address };
    },
    mailPreview: async (draft) => {
      const r = await call<{ html: string }>("POST", "/mail/preview", draft);
      return { html: r.html };
    },
    mailTest: (draft) => call("POST", "/mail/test", draft),
    mailSend: async ({ count, ...draft }) => {
      // A fresh id per tap: a double tap or a retry of the same send cannot send twice (the server repeats the first answer).
      const r = await call<{ campaign: { id: string; total: number } }>("POST", "/mail/send", { ...draft, confirmCount: count, requestId: crypto.randomUUID() });
      return { campaignId: r.campaign.id, recipients: r.campaign.total };
    },
    listCampaigns: async () =>
      (await call<{ campaigns: MailCampaign[] }>("GET", "/mail/campaigns")).campaigns.map((c) => ({
        ...c,
        status: c.status === "done" || c.status === "failed" ? c.status : "sending",
      })),
    listUsers: () => call("GET", "/users"),
    createUser: async (body) => (await call<{ user: Person }>("POST", "/users", body)).user,
    updateUser: async (userId, body) => (await call<{ user: Person }>("PATCH", `/users/${id(userId)}`, body)).user,
    resendUser: (userId) => call("POST", `/users/${id(userId)}/resend`, {}),
    deleteUser: async (userId) => (await call<{ user: Person }>("DELETE", `/users/${id(userId)}`, { confirm: true })).user,
    getReviews: async () => (await call<{ reviews: Reviews }>("GET", "/users/app-reviews")).reviews,
    setReview: async (review, state) => (await call<{ reviews: Reviews }>("PUT", "/users/app-reviews", { review, state })).reviews,
    listFollows: () => call("GET", "/follows"),
    lookupFollow: (text, platform) => call("POST", "/follows/lookup", platform ? { text, platform } : { text }),
    follow: async (platform, platformId) =>
      (await call<{ follow: Follow }>("POST", "/follows", { platform, platformId, permission: true })).follow,
    setFollowAuto: async (platform, platformId, on) =>
      (await call<{ follow: Follow }>("PATCH", `/follows/${id(platform)}/${id(platformId)}`, { autoClips: on })).follow,
    unfollow: (platform, platformId) => call("DELETE", `/follows/${id(platform)}/${id(platformId)}`),
    saveFollowKeys: (platform, keys) => call("PUT", `/follows/keys/${id(platform)}`, keys),
    deleteFollowKeys: (platform) => call("DELETE", `/follows/keys/${id(platform)}`),
    checkFollowKeys: (platform) => call("POST", `/follows/keys/${id(platform)}/check`),
    getWeek: async (week, from, to) => (await call<{ week: WeekView }>("GET", `/weeks/${id(week)}${q({ from, to })}`)).week,
    saveWeekBest: async (week, body) => {
      // keepalive: stars tapped just before the page closes are saved as it goes (WeekView saves on pagehide).
      const out = (await call<{ week: WeekView | string }>("PUT", `/weeks/${id(week)}/best`, body, true)).week;
      // "Nothing changed" may answer with just the week id: read the week as it stands.
      if (typeof out === "string" || !out || !Array.isArray(out.clips))
        return (await call<{ week: WeekView }>("GET", `/weeks/${id(week)}${q({ from: body.from, to: body.to })}`)).week;
      return out;
    },
    // Content Rewards (§38.8)
    crOverview: () => call("GET", "/contentrewards"),
    crConnect: (port) => call("POST", "/contentrewards/connect", { port }),
    crConnectFinish: (body) => call("POST", "/contentrewards/connect/finish", body),
    crCheck: () => call("POST", "/contentrewards/check"),
    crPatchConnection: async (body) => (await call<{ connection: CrConnection }>("PATCH", "/contentrewards/connection", body)).connection,
    crDisconnect: () => call("DELETE", "/contentrewards/connection", undefined, true),
    crCampaigns: async () => (await call<{ campaigns: CampaignSummary[] }>("GET", "/contentrewards/campaigns")).campaigns,
    crAddCampaign: (url) => call("POST", "/contentrewards/campaigns", { url }),
    crCampaign: async (campaignId) => (await call<{ campaign: Campaign }>("GET", `/contentrewards/campaigns/${id(campaignId)}`)).campaign,
    crReadCampaign: async (campaignId, pastedRules) =>
      (await call<{ campaign: Campaign }>("POST", `/contentrewards/campaigns/${id(campaignId)}/read`, pastedRules ? { pastedRules } : {})).campaign,
    crPatchCampaign: async (campaignId, body) => (await call<{ campaign: Campaign }>("PATCH", `/contentrewards/campaigns/${id(campaignId)}`, body)).campaign,
    crLogoUpload: (campaignId, body) => call("POST", `/contentrewards/campaigns/${id(campaignId)}/logo`, body),
    crLogoDone: async (campaignId, key) => (await call<{ campaign: Campaign }>("POST", `/contentrewards/campaigns/${id(campaignId)}/logo/done`, { key })).campaign,
    crLogoLink: async (campaignId, url) => (await call<{ campaign: Campaign }>("POST", `/contentrewards/campaigns/${id(campaignId)}/logo/link`, { url })).campaign,
    crDeleteLogo: async (campaignId) => (await call<{ campaign: Campaign }>("DELETE", `/contentrewards/campaigns/${id(campaignId)}/logo`, undefined, true)).campaign,
    crRemoveCampaign: (campaignId) => call("DELETE", `/contentrewards/campaigns/${id(campaignId)}`, undefined, true),
    crSubmissions: async (query) =>
      (await call<{ submissions: CrSubmission[] }>("GET", `/contentrewards/submissions${q({ clipId: query.clipId, campaignId: query.campaignId, campaignIds: query.campaignIds?.join(",") })}`)).submissions,
    crCheckSubmissions: async (clipId) => (await call<{ submissions: CrSubmission[] }>("POST", "/contentrewards/submissions/check", { clipId })).submissions,
    crSendSubmission: async (postId) => (await call<{ submission: CrSubmission }>("POST", `/contentrewards/submissions/${id(postId)}/send`)).submission,
    crPatchSubmission: async (postId, said) => (await call<{ submission: CrSubmission }>("PATCH", `/contentrewards/submissions/${id(postId)}`, { said })).submission,
    crMoney: () => call("GET", "/contentrewards/money"),
    crRefreshMoney: () => call("POST", "/contentrewards/money/refresh"),
    crSeen: async (key) => {
      await call("POST", "/contentrewards/seen", { key });
    },
    // §39: does this clip fit, Fix it for me, the campaign copy, and All your money.
    crFit: (clipId) => call<ClipFit>("GET", `/contentrewards/fit${q({ clipId })}`),
    crFits: async (clipIds) => (await call<{ clips: ClipFit[] }>("GET", `/contentrewards/fit${q({ clipIds: clipIds.join(",") })}`)).clips,
    crFitCaptions: async (body) => (await call<{ captions: Captions }>("POST", "/contentrewards/fit/captions", body)).captions,
    crRemake: async (campaignId, body) => (await call<{ job: Job }>("POST", `/contentrewards/campaigns/${id(campaignId)}/remake`, body)).job,
    // §41: the campaign finder.
    crFinder: () => call<Finder>("GET", "/contentrewards/finder"),
    crPatchFinder: async (body) => (await call<{ finder: Finder }>("PATCH", "/contentrewards/finder", body)).finder,
    crFinderCheck: () => call("POST", "/contentrewards/finder/check"),
    crFinderSaid: async (campaignId, said) => (await call<{ finder: Finder }>("PATCH", `/contentrewards/finder/matches/${id(campaignId)}`, { said })).finder,
    crFinderAdd: async (campaignId) => (await call<{ campaign: Campaign }>("POST", `/contentrewards/finder/matches/${id(campaignId)}/add`)).campaign,
    crFinderJoined: async () => (await call<{ added: CampaignSummary[] }>("POST", "/contentrewards/finder/joined")).added,
    crFinderAsk: () => call("POST", "/contentrewards/finder/ask"),
    getMoneyEverywhere: () => call("GET", "/money/everywhere"),
    // §40: Get paid.
    getPaid: () => call("GET", "/getpaid"),
    getPaidPlace: (place) => call("GET", `/getpaid/${id(place)}`),
    setGetPaidStep: (step, done) => call("PATCH", "/getpaid/steps", { step, done }),
    stopPaymentReading: () => call("DELETE", "/getpaid/connections/adsense", undefined, true),
    saveWhopKey: (clientId) => call("PUT", "/getpaid/whop/key", { clientId }),
    forgetWhopKey: () => call("DELETE", "/getpaid/whop/key", undefined, true),
    connectWhop: () => call("POST", "/getpaid/whop/connect"),
    stopWhop: () => call("DELETE", "/getpaid/connections/whop", undefined, true),
    // §40.5: Your bank. The two deletes are sent with keepalive: Stop and Forget may run as the page closes.
    getBank: () => bankCall("GET", "/getpaid/bank"),
    bankMakeKey: (again) => bankCall<BankView>("POST", "/getpaid/bank/key", again ? { again: true } : {}),
    bankSaveApp: (body) => bankCall("PUT", "/getpaid/bank/app", body),
    bankCheckApp: () => bankCall("POST", "/getpaid/bank/app/check"),
    bankStep: (step, done) => bankCall<BankView>("PATCH", "/getpaid/bank/steps", { step, done }),
    bankBanks: () => bankCall("GET", "/getpaid/bank/banks"),
    bankConnect: (body) => bankCall("POST", "/getpaid/bank/connect", body),
    bankCheckNow: (first) => bankCall<BankView>("POST", "/getpaid/bank/check", first ? { first: true } : {}),
    bankAnswer: (depositId, answer) => bankCall<BankView>("PATCH", `/getpaid/bank/deposits/${id(depositId)}`, answer),
    bankStopLink: (linkId) => bankCall("DELETE", `/getpaid/bank/links/${id(linkId)}`, undefined, true),
    bankForget: () => bankCall("DELETE", "/getpaid/bank", undefined, true),
    // §46.9: auto-posting's status, and the two test runs.
    autoPostStatus: () => call<AutoPostStatus>("GET", "/autopost"),
    autoPostRun: async (kind) => (await call<{ run: AutoRun }>("POST", "/autopost/run", { kind })).run,
    // §47: Your Mac posts TikTok (the owner's side; the Mac helper's own routes are not called by the app).
    tiktokMacStatus: () => call<TikTokMacStatus>("GET", "/tiktok/mac"),
    tiktokMacLogin: async (action) => (await call<{ helper: MacHelper | null }>("POST", "/tiktok/mac/login", { action })).helper,
    tiktokMacRequest: async (action) => (await call<{ helper: MacHelper | null }>("POST", "/tiktok/mac/request", { action })).helper,
    // `now` and `notOnTikTok` are sent only when true, so every older call's body is exactly as before.
    sendToMac: async (clipIds, now) =>
      (await call<{ results: MacSendResult[] }>("POST", "/tiktok/mac/send", { clipIds, ...(now ? { now: true } : {}) })).results,
    retryMac: (clipId, notOnTikTok, now) =>
      call<{ clip: Clip; posts: Post[] }>("POST", `/clips/${id(clipId)}/tiktok/mac/retry`, {
        ...(notOnTikTok ? { notOnTikTok: true } : {}),
        ...(now ? { now: true } : {}),
      }),
    takeBackFromMac: (clipId) => call<{ clip: Clip; posts: Post[] }>("DELETE", `/clips/${id(clipId)}/tiktok/mac`),
    // §53: CR active, a logo and text on a clip in Review.
    listLogos: async () => (await call<{ logos: Logo[] }>("GET", "/logos")).logos,
    createLogoUpload: (body) => call("POST", "/logos", body),
    completeLogo: async (logoId) => (await call<{ logo: Logo }>("POST", `/logos/${id(logoId)}/complete`)).logo,
    logoFromCampaign: async (campaignId) => (await call<{ logo: Logo }>("POST", "/logos/from-campaign", { campaignId })).logo,
    deleteLogo: (logoId) => call<void>("DELETE", `/logos/${id(logoId)}`),
    // §57: reference videos, "Edit like these".
    listRefVideos: async () => (await call<{ refvideos: RefVideo[] }>("GET", "/refvideos")).refvideos,
    createRefVideo: (body) => call("POST", "/refvideos", body),
    completeRefVideo: async (refId) => (await call<{ refvideo: RefVideo }>("POST", `/refvideos/${id(refId)}/complete`)).refvideo,
    deleteRefVideo: (refId) => call<void>("DELETE", `/refvideos/${id(refId)}`),
    setClipCr: async (clipId, body) => (await call<{ clip: Clip }>("PUT", `/clips/${id(clipId)}/cr`, body)).clip,
    makeOverlay: async (clipId, body) => (await call<{ clip: Clip }>("PUT", `/clips/${id(clipId)}/overlay`, body)).clip,
    resetOverlay: async (clipId) => (await call<{ clip: Clip }>("DELETE", `/clips/${id(clipId)}/overlay`)).clip,
    editTake: async (clipId, take) => (await call<{ clip: Clip }>("PATCH", `/clips/${id(clipId)}/take`, { take })).clip,
  };
}

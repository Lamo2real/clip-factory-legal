// Self sign-up, the unsubscribe link, the list pause and the owner's emails (docs/CONTRACTS.md §111) in memory, with the
// same rules as the API. `window.__cfMock.signup` lets a test or a screenshot close sign-up, fill the day, pause the
// signed-in person (they left the list) or set up sending.
import { announceListPaused, clearListPause } from "../../lib/listPause.ts";
import { ApiError } from "../errors.ts";
import type { Api, MailCampaign, MailSettings, MailStatus, MailStep, MyList, SignupConfig } from "../types.ts";

export type SignupApi = Pick<
  Api,
  | "signupStatus"
  | "getSignupConfig"
  | "putSignupConfig"
  | "getUnsub"
  | "unsubscribe"
  | "getMyList"
  | "joinList"
  | "joinSelf"
  | "mailStatus"
  | "getMailSettings"
  | "putMailSettings"
  | "mailPreview"
  | "mailTest"
  | "mailSend"
  | "listCampaigns"
>;

export interface MockSignupControls {
  /** Sign-up open or closed (the owner's switch). */
  setOpen(on: boolean): void;
  /** Today's cap used up. */
  setFull(on: boolean): void;
  /** The signed-in person left the list: the app shows the kind pause screen. */
  setPaused(on: boolean): void;
  /** Sending set up (domain, records, access, address all done). */
  setMailReady(on: boolean): void;
  /** How many people are on the list (what "Send to everyone" counts). */
  setSubscribers(n: number): void;
}

/** True while the pretend signed-in person has left the list: `me` answers 403 list_paused. */
export function signupApi(opts: { delay: () => Promise<void>; subscribed: () => number }): {
  api: SignupApi;
  controls: MockSignupControls;
  paused: () => boolean;
} {
  let open = true;
  let full = false;
  let paused = false;
  let ready = false;
  let subscribers: number | null = null;
  const config: SignupConfig = { open: true, dailyCap: 20, jobLimit: 5, usedToday: 4 };
  const settings: MailSettings = { senderName: "", replyTo: "", postalAddress: "" };
  const campaigns: MailCampaign[] = [
    {
      id: "mock-camp-1",
      subject: "Welcome to Clip Factory",
      createdAt: "2026-12-10T09:00:00.000Z",
      status: "done",
      total: 41,
      sent: 39,
      skipped: 2,
      failed: 0,
    },
  ];
  let n = 1;
  const gone = new Set<string>();

  const steps = (): MailStep[] => [
    {
      id: "domain",
      title: "Tell me your sending domain",
      text: "The web address your emails come from, like mail.yourname.com.",
      done: ready,
    },
    {
      id: "dns",
      title: "Copy 3 records",
      text: "Paste these into where you manage your domain, then tap Check again.",
      done: ready,
      records: [
        { type: "CNAME", name: "abc1._domainkey.example.org", value: "abc1.dkim.example.net" },
        { type: "CNAME", name: "abc2._domainkey.example.org", value: "abc2.dkim.example.net" },
        { type: "CNAME", name: "abc3._domainkey.example.org", value: "abc3.dkim.example.net" },
      ],
    },
    {
      id: "access",
      title: "Ask AWS to let you send",
      text: "A new sending account starts in a sandbox. One request lifts it.",
      done: ready,
      copyText: "I send a few emails a month to people who signed up for them and agreed. Every email has a one-tap unsubscribe.",
      link: "https://console.aws.amazon.com/support/home#/case/create?issueType=service-limit-increase",
    },
    {
      id: "address",
      title: "Save your postal address",
      text: "Every email must carry it. It is the law.",
      done: settings.postalAddress.trim().length > 4,
    },
  ];
  const status = (): MailStatus => ({
    ready: ready && steps().every((s) => s.done),
    steps: steps(),
    subscribers: subscribers ?? opts.subscribed(),
  });

  const api: SignupApi = {
    async signupStatus() {
      await opts.delay();
      return { open, full };
    },
    async getSignupConfig() {
      await opts.delay();
      return { ...config, open };
    },
    async putSignupConfig(body) {
      await opts.delay();
      if (body.open !== undefined) open = config.open = body.open;
      if (body.dailyCap !== undefined) config.dailyCap = Math.max(0, Math.min(500, Math.round(body.dailyCap)));
      if (body.jobLimit !== undefined) config.jobLimit = Math.max(0, Math.min(1000, Math.round(body.jobLimit)));
      return { ...config, open };
    },
    async getUnsub(token) {
      await opts.delay();
      if (token === "old") return { valid: false };
      if (token === "test") return { valid: true, state: "subscribed", test: true };
      return { valid: true, state: gone.has(token) ? "unsubscribed" : "subscribed" };
    },
    async unsubscribe(token) {
      await opts.delay();
      if (token === "old") throw new ApiError(404, "not_found", "This link is old.");
      if (token !== "test") gone.add(token);
      return { state: "unsubscribed" as const };
    },
    async getMyList(): Promise<MyList> {
      await opts.delay();
      return {
        state: paused ? "unsubscribed" : "subscribed",
        consentAt: "2026-12-01T10:00:00.000Z",
        consentVersion: "2026-12-18.1",
      };
    },
    async joinList() {
      await opts.delay();
      paused = false;
      clearListPause();
      return { state: "subscribed" as const, consentAt: new Date().toISOString(), consentVersion: "2026-12-18.1" };
    },
    async joinSelf() {
      await opts.delay();
      return { joined: true };
    },
    async mailStatus() {
      await opts.delay();
      return status();
    },
    async getMailSettings() {
      await opts.delay();
      return { ...settings };
    },
    async putMailSettings(body) {
      await opts.delay();
      Object.assign(settings, body);
      return { ...settings };
    },
    async mailPreview(draft) {
      await opts.delay();
      return {
        html: `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#f3f3f1;font-family:system-ui,sans-serif"><div style="max-width:560px;margin:24px auto;background:#fff;border-radius:16px;padding:28px;color:#1a1a1a"><h1 style="font-size:22px;margin:0 0 14px">${draft.subject.replace(/</g, "&lt;")}</h1><div style="line-height:1.55">${draft.body}</div><hr style="border:0;border-top:1px solid #e3e3e0;margin:26px 0 12px"><p style="font-size:12px;color:#777;margin:0">You get this because you signed up to Clip Factory, which is free in return for these emails. <u>Unsubscribe</u></p></div>`,
      };
    },
    async mailTest() {
      await opts.delay();
      if (!status().ready) throw new ApiError(409, "mail_not_ready", "Sending needs one setup step first.");
      return { sent: true as const };
    },
    async mailSend(draft) {
      await opts.delay();
      if (!status().ready) throw new ApiError(409, "mail_not_ready", "Sending needs one setup step first.");
      const total = subscribers ?? opts.subscribed();
      if (draft.count !== total) throw new ApiError(409, "conflict", "The list changed. Check the number and try again.");
      const id = `mock-camp-${++n}`;
      campaigns.unshift({
        id,
        subject: draft.subject,
        createdAt: new Date().toISOString(),
        status: "sending",
        total,
        sent: 0,
        skipped: 0,
        failed: 0,
      });
      return { campaignId: id, recipients: total };
    },
    async listCampaigns() {
      await opts.delay();
      return JSON.parse(JSON.stringify(campaigns)) as MailCampaign[];
    },
  };
  const controls: MockSignupControls = {
    setOpen: (on) => void (open = config.open = on),
    setFull: (on) => void (full = on),
    setPaused(on) {
      paused = on;
      if (on) announceListPaused();
      else clearListPause();
    },
    setMailReady: (on) => {
      ready = on;
      if (on) settings.postalAddress ||= "1 Example Street, Example City";
    },
    setSubscribers: (v) => void (subscribers = v),
  };
  return { api, controls, paused: () => paused };
}

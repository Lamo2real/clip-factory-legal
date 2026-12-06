// How long a setup takes and what it costs shows only while there is something to set up (docs/CONTRACTS.md §69): the
// cards on Set up posting, each setup page's header, Content Rewards' card and page, and Get paid's cards and pages.
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api, CrConnection, GetPaidCard, GetPaidStatus, PlatformSetup, SetupOverview } from "../src/api/types.ts";
import { GUIDES, timeLine } from "../src/setup/index.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let current: Api;
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => current }));
vi.mock("../src/lib/config.ts", () => ({ config: () => ({ wsUrl: "ws://test" }), isMock: true }));
vi.mock("../src/lib/live.ts", () => ({
  startLive: () => undefined,
  stopLive: () => undefined,
  useLiveEvents: () => undefined,
  useLivePoll: () => undefined,
  onLiveSignal: () => () => undefined,
}));

const { SessionProvider } = await import("../src/app/session.tsx");
const { ToastProvider } = await import("../src/components/Toasts.tsx");
const { SetupList } = await import("../src/screens/settings/setup/SetupList.tsx");
const { SetupPlatform } = await import("../src/screens/settings/setup/SetupPlatform.tsx");
const { CrSetup } = await import("../src/screens/settings/setup/CrSetup.tsx");
const { GetPaidList } = await import("../src/screens/getpaid/GetPaidList.tsx");
const { GetPaidPage } = await import("../src/screens/getpaid/GetPaidPage.tsx");
const { mockApi } = await import("../src/api/mock/index.ts");
const { seed } = await import("../src/api/mock/fixtures.ts");
const { forgetLoaded } = await import("../src/lib/hooks.ts");
const { resetCr, crSetupDone } = await import("../src/lib/contentRewards.ts");
const { resetGetPaid } = await import("../src/lib/getPaid.ts");
const { getPaidDone, getPaidTime } = await import("../src/getpaid/index.ts");

const CR_TIME = "About 10 minutes · Free";
const conn = (over: Partial<CrConnection> = {}): CrConnection => ({
  status: "connected",
  canSubmit: true,
  crLinked: {},
  stepsDone: [],
  pilotEmail: { to: "", subject: "", body: "", mailto: "" },
  ...over,
});

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  forgetLoaded();
  resetCr();
  resetGetPaid();
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener: () => undefined, removeEventListener: () => undefined }));
  Element.prototype.scrollIntoView = () => undefined;
  window.scrollBy = () => undefined;
  current = mockApi(seed());
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function draw(node: ReactNode, ready: () => boolean) {
  await act(async () =>
    root.render(
      <ToastProvider>
        <SessionProvider onSignOut={() => undefined}>{node}</SessionProvider>
      </ToastProvider>,
    ),
  );
  for (let i = 0; i < 150 && !ready(); i++) await act(async () => await new Promise((r) => setTimeout(r, 20)));
  expect(ready()).toBe(true);
}

/** The pretend server, with YouTube plain Ready and TikTok working but waiting for its review. */
async function setups(): Promise<SetupOverview> {
  const all = await mockApi(seed()).getSetup();
  const patch = (s: PlatformSetup): PlatformSetup => {
    if (s.platform === "youtube") return { ...s, ready: true, account: { ...s.account, status: "connected" }, gates: [] };
    if (s.platform === "tiktok") return { ...s, ready: true, account: { ...s.account, status: "connected" }, gates: [{ key: "posting_audit", state: "limited" }] };
    return { ...s, ready: false };
  };
  return { ...all, platforms: all.platforms.map(patch) };
}

describe("Set up posting", () => {
  it("a Ready card has no time line; every other card keeps its own", async () => {
    const data = await setups();
    current = { ...current, getSetup: async () => data };
    await draw(<SetupList />, () => host.querySelectorAll("ul[aria-label='The five platforms'] a.setup-card").length === 5);
    const card = (p: string) => host.querySelector(`a.setup-card[data-platform='${p}']`)!;
    expect(card("youtube").querySelector(".setup-card__state")!.textContent).toBe("Ready");
    expect(card("youtube").querySelector(".setup-card__time")).toBeNull();
    for (const p of ["tiktok", "instagram", "facebook", "x"] as const) expect(card(p).querySelector(".setup-card__time")!.textContent, p).toBe(timeLine(GUIDES[p]));
  });

  it("the platform page's header: gone when Ready, there while waiting for review", async () => {
    const data = await setups();
    current = { ...current, getSetup: async () => data };
    await draw(<SetupPlatform platform="youtube" />, () => !!host.querySelector(".setup-head .ring") && !host.querySelector(".setup-skel"));
    expect(host.querySelector(".setup-head__meta")).toBeNull();
    expect(host.querySelector(".setup-head__checked")).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    await draw(<SetupPlatform platform="tiktok" />, () => !!host.querySelector(".setup-head .ring") && !host.querySelector(".setup-skel"));
    expect(host.querySelector(".setup-head__meta")!.textContent).toBe(timeLine(GUIDES.tiktok));
  });
});

describe("Content Rewards", () => {
  it("done only with all three steps and nobody waited for", () => {
    expect(crSetupDone(null)).toBe(false);
    expect(crSetupDone(conn({ status: "needs_reconnect" }))).toBe(false);
    expect(crSetupDone(conn({ status: "read_only", canSubmit: false, pilotSentAt: "2026-11-21T17:25:26Z" }))).toBe(false);
    expect(crSetupDone(conn({ crLinked: { youtube: false } }))).toBe(false);
    expect(crSetupDone(conn({ status: "read_only", canSubmit: false, crLinked: { youtube: true } }))).toBe(true);
    expect(crSetupDone(conn({ crLinked: { youtube: true } }))).toBe(true);
  });

  for (const [name, c, shown] of [
    ["connected", conn({ crLinked: { youtube: true } }), false],
    ["signed out", conn({ status: "needs_reconnect", canSubmit: false }), true],
  ] as const) {
    const api = () => ({ ...current, crOverview: async () => ({ connection: c, campaigns: [], money: { state: "none_yet", campaigns: [], celebrations: [] }, waitingSends: [] }) }) as unknown as Api;
    it(`${name}: the card ${shown ? "keeps" : "drops"} the line`, async () => {
      current = api();
      await draw(<SetupList />, () => !!host.querySelector("a.cr-setup-card"));
      expect(host.querySelector("a.cr-setup-card")!.textContent!.includes(CR_TIME)).toBe(shown);
    });
    it(`${name}: the page ${shown ? "keeps" : "drops"} the line`, async () => {
      current = api();
      await draw(<CrSetup />, () => !!host.querySelector(".setup-head") && !host.querySelector(".setup-skel"));
      expect(host.querySelector(".setup-head")!.textContent!.includes(CR_TIME)).toBe(shown);
    });
  }
});

describe("Get paid", () => {
  const STATUSES: [GetPaidStatus, boolean][] = [
    ["can_get_paid", true],
    ["you_said_done", true],
    ["on_hold", false],
    ["not_allowed", false],
    ["not_set_up", false],
    ["checking", false],
    ["not_connected", false],
    ["not_started", false],
  ];
  it("done is Can get paid, from the app or from the owner, and nothing else", () => {
    for (const [status, done] of STATUSES) expect(getPaidDone(status), status).toBe(done);
    expect(getPaidDone(undefined)).toBe(false);
  });

  async function withStatus(youtube: GetPaidStatus) {
    const base = mockApi(seed());
    const view = await base.getPaid();
    const places = view.places.map((p): GetPaidCard => ({ ...p, status: p.place === "youtube" ? youtube : "not_started" }));
    current = { ...base, getPaid: async () => ({ ...view, places }) };
  }

  it("the list: a done card has no time line, the others keep theirs", async () => {
    await withStatus("can_get_paid");
    await draw(<GetPaidList />, () => !!host.querySelector("a.gp-card[data-place='youtube']"));
    expect(host.querySelector("a.gp-card[data-place='youtube'] .setup-card__time")).toBeNull();
    expect(host.querySelector("a.gp-card[data-place='tiktok'] .setup-card__time")!.textContent).toBe(getPaidTime("tiktok"));
  });

  for (const [status, done] of [
    ["you_said_done", true],
    ["on_hold", false],
  ] as const)
    it(`the place page, ${status}: the line is ${done ? "gone" : "there"}`, async () => {
      await withStatus(status);
      await draw(<GetPaidPage place="youtube" />, () => !!host.querySelector(".gp-head .ring"));
      expect(host.querySelector(".setup-head__meta")?.textContent ?? null).toBe(done ? null : getPaidTime("youtube"));
    });
});

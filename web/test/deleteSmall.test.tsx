// Owner, 2026-11-29: "Nothing should not be deletable." Four small deletes in Clip Factory: the campaign logo (Remove,
// with Undo), a platform's saved developer keys (Remove keys, asked first: it disconnects), the other devices that get
// notifications (Remove on each), and the Whop key (Forget my key, asked first, only once Whop reading is stopped).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api, Campaign, PayConn, PlatformSetup, PushDevice } from "../src/api/types.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let current: Partial<Api> = {};
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => current as Api }));
vi.mock("../src/lib/contentRewards.ts", async (orig) => ({ ...(await orig<object>()), reloadCr: async () => undefined }));
vi.mock("../src/lib/getPaid.ts", async (orig) => ({ ...(await orig<object>()), reloadGetPaid: async () => undefined }));

const { LogoBox, LOGO_REMOVED, LOGO_UNDO_MS } = await import("../src/screens/campaigns/LogoBox.tsx");
const { KeyForm } = await import("../src/screens/settings/setup/KeyForm.tsx");
const { OtherDevices, OTHER_DEVICES } = await import("../src/screens/settings/NotifyBranch.tsx");
const { WhopCard, WHOP_FORGET, WHOP_FORGET_Q } = await import("../src/screens/getpaid/WhopCard.tsx");
const { ToastProvider } = await import("../src/components/Toasts.tsx");
const push = await import("../src/lib/push.ts");

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const draw = async (node: React.ReactNode) => {
  act(() => root.render(<ToastProvider>{node}</ToastProvider>));
  await settle();
};
/** A button by its words, anywhere on the page (sheets are drawn on document.body). */
const button = (text: string) => [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === text);
const tap = async (text: string) => {
  const b = button(text);
  expect(b, text).toBeTruthy();
  await act(async () => b!.click());
  await settle();
};

describe("campaign logo: Remove", () => {
  const campaign = { campaignId: "c1", membership: "in", logo: { needed: true, state: "ready", url: "https://x/logo.png" } } as unknown as Campaign;

  it("hides the logo at once, Undo keeps it, and only the time running out calls the API", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const crDeleteLogo = vi.fn(async () => ({ ...campaign, logo: { needed: true, state: "none" } }) as Campaign);
    current = { crDeleteLogo };
    const onCampaign = vi.fn();
    await draw(<LogoBox campaign={campaign} onCampaign={onCampaign} />);
    expect(button("Change")).toBeTruthy();
    const remove = button("Remove")!;
    expect(remove.querySelector("svg")).toBeTruthy(); // the bin beside the word

    await tap("Remove");
    expect(host.querySelector(".cr-logo__ready")).toBeNull();
    expect(document.body.textContent).toContain(LOGO_REMOVED);
    await tap("Undo");
    expect(host.querySelector(".cr-logo__ready")).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(LOGO_UNDO_MS + 1000));
    expect(crDeleteLogo).not.toHaveBeenCalled();

    await tap("Remove");
    await act(async () => vi.advanceTimersByTimeAsync(LOGO_UNDO_MS + 1000));
    await settle();
    expect(crDeleteLogo).toHaveBeenCalledWith("c1");
    expect(onCampaign).toHaveBeenCalledWith(expect.objectContaining({ logo: { needed: true, state: "none" } }));
  });
});

describe("platform keys: Remove keys", () => {
  const saved: PlatformSetup = {
    platform: "tiktok",
    stepsDone: [],
    ready: true,
    keys: { saved: true, hints: { clientId: "aw12…cd" } },
    account: { platform: "tiktok", status: "connected", handle: "@me" },
    gates: [],
  } as unknown as PlatformSetup;

  it("asks first, says it disconnects the account and is long work to set up again, and Keep them does nothing", async () => {
    const after = { ...saved, keys: { saved: false }, account: { platform: "tiktok", status: "not_connected" } } as PlatformSetup;
    const deleteSetupKeys = vi.fn(async () => undefined);
    current = { deleteSetupKeys, getPlatformSetup: vi.fn(async () => after) };
    const onSaved = vi.fn();
    await draw(<KeyForm platform="tiktok" setup={saved} primary={false} onSaved={onSaved} />);
    await tap("Remove keys");
    const sheet = document.body.querySelector("[role='dialog']")!;
    expect(sheet.textContent).toContain("Remove your TikTok keys?");
    expect(sheet.textContent).toContain("disconnects your TikTok account (@me)");
    expect(sheet.textContent).toContain("long work");
    await tap("Keep them");
    expect(document.body.querySelector("[role='dialog']")).toBeNull();
    expect(deleteSetupKeys).not.toHaveBeenCalled();

    await tap("Remove keys");
    await tap("Remove");
    expect(deleteSetupKeys).toHaveBeenCalledWith("tiktok");
    expect(onSaved).toHaveBeenCalledWith(after);
  });
});

describe("notifications: your other devices", () => {
  const dev = (deviceId: string, deviceLabel: string): PushDevice => ({ deviceId, kind: "webpush", deviceLabel, createdAt: "2026-11-20T10:00:00.000Z", updatedAt: "2026-11-20T10:00:00.000Z" });

  it("lists every device but this one, and Remove (asked first) takes only that one away", async () => {
    const here = push.deviceId();
    const deletePushDevice = vi.fn(async () => undefined);
    current = { listPushDevices: vi.fn(async () => [dev(here, "Mac"), dev("otherdevice01", "iPhone"), dev("otherdevice02", "iPad")]), deletePushDevice };
    await draw(<OtherDevices />);
    const fold = host.querySelector("[data-notify='devices']")!;
    expect(fold.textContent).toContain(`${OTHER_DEVICES} (2)`);
    expect(fold.querySelector(`[data-device='${here}']`)).toBeNull();
    await act(async () => fold.querySelector<HTMLButtonElement>("[data-device='otherdevice01'] button")!.click());
    const sheet = document.body.querySelector("[role='dialog']")!;
    expect(sheet.textContent).toContain("Remove iPhone?");
    await act(async () => [...sheet.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Remove")!.click());
    await settle();
    expect(deletePushDevice).toHaveBeenCalledWith("otherdevice01");
    expect(host.querySelector("[data-device='otherdevice01']")).toBeNull();
    expect(host.textContent).toContain(`${OTHER_DEVICES} (1)`);
  });

  it("shows nothing when this is the only device", async () => {
    current = { listPushDevices: vi.fn(async () => [dev(push.deviceId(), "Mac")]) };
    await draw(<OtherDevices />);
    expect(host.querySelector("[data-notify='devices']")).toBeNull();
  });
});

describe("Whop: Forget my key", () => {
  const whop = (over: Partial<PayConn> = {}): PayConn => ({ source: "whop", status: "keys_saved", keyHint: "app_Ab…3456", ...over }) as PayConn;

  it("asks first, then forgets the key", async () => {
    const forgetWhopKey = vi.fn(async () => undefined);
    current = { forgetWhopKey };
    await draw(<WhopCard conn={whop()} main result={null} />);
    await tap(WHOP_FORGET);
    expect(document.body.querySelector("[role='dialog']")!.textContent).toContain(WHOP_FORGET_Q);
    await tap("Keep it");
    expect(forgetWhopKey).not.toHaveBeenCalled();
    await tap(WHOP_FORGET);
    await tap("Forget it");
    expect(forgetWhopKey).toHaveBeenCalledTimes(1);
  });

  it("is not offered while Clip Factory still reads Whop (Stop reading Whop comes first)", async () => {
    current = {};
    await draw(<WhopCard conn={whop({ status: "connected" })} main result={null} />);
    expect(button(WHOP_FORGET)).toBeUndefined();
    expect(button("Stop reading Whop")).toBeTruthy();
  });
});

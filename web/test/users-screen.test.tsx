// Settings › People and the welcome page (docs/CONTRACTS.md §109.6, §109.7), drawn against the mock People routes.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../src/api/types.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { usersApi } = await import("../src/api/mock/users.ts");
let mock = usersApi({ delay: async () => undefined, owner: () => ({ id: "o", email: "owner@example.com" }) });
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => mock.api as unknown as Api }));
let role: "owner" | "member" = "owner";
vi.mock("../src/app/session.tsx", () => ({ useSessionIfAny: () => ({ me: { role } }), useSession: () => ({ me: { role } }) }));

const signInInvite = vi.fn();
const setNewPassword = vi.fn();
vi.mock("../src/lib/auth.ts", async (orig) => ({
  ...(await orig<object>()),
  signInInvite: (...a: unknown[]) => signInInvite(...a),
  auth: () => ({ setNewPassword }),
}));

const { UsersBranch } = await import("../src/screens/settings/UsersBranch.tsx");
const { Welcome } = await import("../src/screens/Welcome.tsx");
const { ToastProvider } = await import("../src/components/Toasts.tsx");
const link = await import("../src/lib/welcomeLink.ts");

let host: HTMLElement;
let root: Root;
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const text = () => document.body.textContent ?? "";
const button = (name: RegExp) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => name.test(b.textContent ?? "") || name.test(b.getAttribute("aria-label") ?? ""));
const click = (el: Element | undefined) => act(async () => void el?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
function type(el: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  role = "owner";
  mock = usersApi({ delay: async () => undefined, owner: () => ({ id: "o", email: "owner@example.com" }) });
  mock.controls.seed();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

const draw = async (ui: React.ReactNode) => {
  act(() => root.render(<ToastProvider onError={() => undefined}>{ui}</ToastProvider>));
  await flush();
  await flush();
};

describe("Settings › People", () => {
  it("lists everyone with one word of status and their jobs", async () => {
    await draw(<UsersBranch />);
    expect(text()).toContain("Maya");
    expect(text()).toContain("Active");
    expect(text()).toContain("Invited");
    expect(text()).toContain("Paused");
    expect(text()).toContain("7 of 20 jobs");
    expect(text()).toContain("You");
  });

  it("adds a person and shows them as Invited", async () => {
    await draw(<UsersBranch />);
    await click(button(/^Add person$/));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    // An empty form says what is missing.
    await click(button(/^Send invite$/));
    expect(text()).toContain("Type their name.");
    type(document.querySelector<HTMLInputElement>('[role="dialog"] input:not([type="email"])')!, "Zoe");
    type(document.querySelector<HTMLInputElement>('[role="dialog"] input[type="email"]')!, "zoe@example.com");
    await click(button(/^Send invite$/));
    await flush();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(text()).toContain("Zoe");
    expect(text()).toContain("Invite sent to Zoe");
    expect((await mock.api.listUsers()).invitesLeftToday).toBe(19);
  });

  it("says when an email is taken", async () => {
    await draw(<UsersBranch />);
    await click(button(/^Add person$/));
    type(document.querySelector<HTMLInputElement>('[role="dialog"] input:not([type="email"])')!, "Maya Two");
    type(document.querySelector<HTMLInputElement>('[role="dialog"] input[type="email"]')!, "maya@example.com");
    await click(button(/^Send invite$/));
    await flush();
    expect(text()).toContain("Someone already has that email.");
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("pauses a person from their sheet", async () => {
    await draw(<UsersBranch />);
    await click(button(/^Maya, Active/));
    await click(document.querySelector('[role="switch"]') ?? undefined);
    await flush();
    expect((await mock.api.listUsers()).users.find((u) => u.name === "Maya")?.status).toBe("paused");
  });

  it("deletes only on the second tap, and the row shows Deleting", async () => {
    await draw(<UsersBranch />);
    await click(button(/^Maya, Active/));
    await click(button(/^Delete Maya$/));
    expect(text()).toContain("can't be undone");
    await click(button(/^Delete Maya$/));
    expect((await mock.api.listUsers()).users.some((u) => u.name === "Maya")).toBe(true);
    expect(button(/Tap again to delete Maya/)).toBeDefined();
    await click(button(/Tap again to delete Maya/));
    await flush();
    expect(text()).toContain("Deleting…");
    expect((await mock.api.listUsers()).users.find((u) => u.name === "Maya")?.status).toBe("deleting");
  });

  it("is not the owner's page for a member", async () => {
    role = "member";
    await draw(<UsersBranch />);
    expect(text()).toContain("Only the owner can do this");
    expect(button(/Add person/)).toBeUndefined();
  });
});

describe("the welcome page", () => {
  beforeEach(() => {
    link.forgetWelcomeLink();
    history.replaceState(null, "", "/welcome#e=sam%40example.com&c=Mock-Code-1234");
  });

  it("opens filled in, wipes the address, and goes through both steps", async () => {
    signInInvite.mockResolvedValue({ kind: "new_password" });
    setNewPassword.mockResolvedValue({ kind: "done" });
    const done = vi.fn();
    await draw(<Welcome onDone={done} />);
    expect(location.hash).toBe("");
    // The link had the email and the code, so nobody has to tap: the page signs them in by itself.
    await flush();
    expect(signInInvite).toHaveBeenCalledWith("sam@example.com", "Mock-Code-1234", null);
    expect(text()).toContain("Pick a password");
    // A weak one is stopped; a made one ticks every rule.
    await click(button(/Make one for me/));
    const input = document.querySelector<HTMLInputElement>('input[autocomplete="new-password"]')!;
    expect(input.value).toHaveLength(16);
    expect(document.querySelectorAll(".welcome__checks li.is-ok")).toHaveLength(5);
    await click(button(/Save and start/));
    await flush();
    expect(setNewPassword).toHaveBeenCalledWith(input.value);
    expect(text()).toContain("You are in");
  });

  it("says an old code is old, in plain words", async () => {
    signInInvite.mockRejectedValue(Object.assign(new Error("Incorrect username or password."), { name: "NotAuthorizedException" }));
    await draw(<Welcome onDone={() => undefined} />);
    await flush();
    expect(text()).toContain("That code is old");
    expect(text()).toContain("Hi, welcome");
    // The form is the fallback, filled in from the link.
    expect(document.querySelector<HTMLInputElement>('input[type="email"]')!.value).toBe("sam@example.com");
    expect(document.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')!.value).toBe("Mock-Code-1234");
  });

  it("shows a calm note for a paused account", async () => {
    signInInvite.mockRejectedValue(Object.assign(new Error("User is disabled."), { name: "NotAuthorizedException" }));
    await draw(<Welcome onDone={() => undefined} />);
    await flush();
    expect(text()).toContain("Your account is paused for now");
  });

  it("signs a person who is already in out first", async () => {
    signInInvite.mockResolvedValue({ kind: "new_password" });
    const out = vi.fn(async () => undefined);
    await draw(<Welcome onDone={() => undefined} replaceSession={out} />);
    await flush();
    expect(out).toHaveBeenCalledTimes(1);
    expect(signInInvite).toHaveBeenCalledTimes(1);
  });

  it("offers Paste when the link had no code", async () => {
    link.forgetWelcomeLink();
    history.replaceState(null, "", "/welcome#e=sam%40example.com");
    await draw(<Welcome onDone={() => undefined} />);
    expect(button(/^Paste$/)).toBeDefined();
  });
});

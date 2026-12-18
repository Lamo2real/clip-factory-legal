// Sign up, the unsubscribe page and the pause screen (docs/CONTRACTS.md §111), drawn against the mock routes.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Api } from "../src/api/types.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { signupApi } = await import("../src/api/mock/signup.ts");
let mock = signupApi({ delay: async () => undefined, subscribed: () => 3 });
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => mock.api as unknown as Api }));

const signUp = vi.fn();
const confirmSignUp = vi.fn();
const signIn = vi.fn();
vi.mock("../src/lib/auth.ts", async (orig) => ({
  ...(await orig<object>()),
  auth: () => ({ signUp, confirmSignUp, signIn, resendCode: vi.fn() }),
}));

const { SignUp } = await import("../src/screens/signup/SignUp.tsx");
const { Unsubscribe } = await import("../src/screens/signup/Unsubscribe.tsx");
const { ListPaused } = await import("../src/screens/signup/ListPaused.tsx");
const { CONSENT_HASH, CONSENT_VERSION } = await import("../src/lib/consent.ts");

let host: HTMLElement;
let root: Root;
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const text = () => document.body.textContent ?? "";
const button = (name: RegExp) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => name.test(b.textContent ?? ""));
const click = (el: Element | undefined | null) => act(async () => void el?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
function type(el: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const draw = async (ui: React.ReactNode) => {
  act(() => root.render(ui));
  await flush();
};

beforeEach(() => {
  mock = signupApi({ delay: async () => undefined, subscribed: () => 3 });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  signUp.mockResolvedValue(undefined);
  confirmSignUp.mockResolvedValue(undefined);
  signIn.mockResolvedValue({ kind: "done" });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

const fill = async () => {
  type(document.querySelector<HTMLInputElement>('input[type="email"]')!, "kim@example.com");
  type(document.querySelector<HTMLInputElement>('input[autocomplete="new-password"]')!, "Correct-horse-9");
};

describe("Sign up", () => {
  it("shows the price, and the box starts empty with the button off", async () => {
    await draw(<SignUp full={false} onStep={() => undefined} onDone={() => undefined} onBack={() => undefined} />);
    expect(text()).toContain("Clip Factory is free.");
    expect(text()).toContain("The price: you get my emails.");
    const box = document.querySelector<HTMLInputElement>('.consent-box input[type="checkbox"]')!;
    expect(box.checked).toBe(false);
    expect(text()).toContain("Yes, send me emails");
    expect(text()).toContain("Tick the box to sign up");
    expect(button(/^Sign up$/)!.getAttribute("aria-disabled")).toBe("true");
    await fill();
    await click(button(/^Sign up$/));
    expect(signUp).not.toHaveBeenCalled();
  });

  it("sends the exact proof once the box is ticked, then asks for the code", async () => {
    await draw(<SignUp full={false} onStep={() => undefined} onDone={() => undefined} onBack={() => undefined} />);
    await fill();
    await click(document.querySelector('.consent-box input[type="checkbox"]'));
    expect(button(/^Sign up$/)!.getAttribute("aria-disabled")).toBeNull();
    expect(text()).not.toContain("Tick the box to sign up");
    await click(button(/^Sign up$/));
    await flush();
    expect(signUp).toHaveBeenCalledWith("kim@example.com", "Correct-horse-9", { consent: "yes", version: CONSENT_VERSION, textHash: CONSENT_HASH });
    expect(text()).toContain("Check your");
    expect(button(/Send a new code/)).toBeTruthy();
  });

  it("signs in after the code, makes sure of the profile, and celebrates", async () => {
    const done = vi.fn();
    await draw(<SignUp full={false} onStep={() => undefined} onDone={done} onBack={() => undefined} />);
    await fill();
    await click(document.querySelector('.consent-box input[type="checkbox"]'));
    await click(button(/^Sign up$/));
    await flush();
    type(document.querySelector<HTMLInputElement>(".signup-code")!, "123456");
    await click(button(/^Confirm$/));
    await flush();
    await flush();
    expect(confirmSignUp).toHaveBeenCalledWith("kim@example.com", "123456");
    expect(signIn).toHaveBeenCalledWith("kim@example.com", "Correct-horse-9");
    expect(text()).toContain("You are");
  });

  it("shows the kind full-today card when the server says full", async () => {
    signUp.mockRejectedValue(Object.assign(new Error("PreSignUp failed with error SIGNUP_FULL."), { name: "UserLambdaValidationException" }));
    await draw(<SignUp full={false} onStep={() => undefined} onDone={() => undefined} onBack={() => undefined} />);
    await fill();
    await click(document.querySelector('.consent-box input[type="checkbox"]'));
    await click(button(/^Sign up$/));
    await flush();
    expect(text()).toContain("Sign-ups are full today. Try again tomorrow.");
  });

  it("opens straight on the full card when today is already used up", async () => {
    await draw(<SignUp full onStep={() => undefined} onDone={() => undefined} onBack={() => undefined} />);
    expect(text()).toContain("Try again tomorrow");
    expect(document.querySelector(".consent-box")).toBeNull();
  });
});

describe("The unsubscribe page", () => {
  it("opens with one button and changes nothing until it is tapped", async () => {
    const unsub = vi.spyOn(mock.api, "unsubscribe");
    await draw(<Unsubscribe token="v1.abc" onOpenApp={() => undefined} />);
    expect(text()).toContain("Stop Clip Factory emails?");
    expect(unsub).not.toHaveBeenCalled();
    await click(button(/^Unsubscribe$/));
    await flush();
    expect(unsub).toHaveBeenCalledWith("v1.abc");
    expect(text()).toContain("unsubscribed");
    expect(button(/Join the list again/)).toBeTruthy();
  });
  it("is kind about an old link and a test link", async () => {
    await draw(<Unsubscribe token="old" onOpenApp={() => undefined} />);
    expect(text()).toContain("This link is old");
    await draw(<Unsubscribe token="test" onOpenApp={() => undefined} />);
    await click(button(/^Unsubscribe$/));
    await flush();
    expect(text()).toContain("only a test");
    expect(button(/Join the list again/)).toBeFalsy();
  });
});

describe("The pause screen", () => {
  it("has one main button that joins again with the words and the proof", async () => {
    const join = vi.spyOn(mock.api, "joinList");
    const joined = vi.fn();
    await draw(<ListPaused onJoined={joined} onSignOut={() => undefined} />);
    expect(text()).toContain("The price: you get my emails.");
    await click(button(/Join the list again/));
    await flush();
    expect(join).toHaveBeenCalledWith({ version: CONSENT_VERSION, textHash: CONSENT_HASH });
    expect(joined).toHaveBeenCalled();
  });
});

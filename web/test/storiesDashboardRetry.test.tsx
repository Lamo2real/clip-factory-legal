// Clips Funded › Dashboard after a failed load: a second failure reads the same sentence, so Try again itself shows it
// is trying; once the server is back, the same tap brings the page.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ToastProvider } from "../src/components/Toasts.tsx";
import { forgetLoaded } from "../src/lib/hooks.ts";
import { setStoriesApi } from "../src/stories/api/client.ts";
import { mockStoriesApi } from "../src/stories/api/mock/index.ts";
import { setMockLatency } from "../src/stories/api/mock/store.ts";
import { DashboardScreen } from "../src/stories/screens/Dashboard.tsx";
import { forgetDashboards, forgetOnboarding } from "../src/stories/ui.tsx";
import { resetWorkspaceMemory } from "../src/stories/workspace.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const settle = async () => {
  for (let i = 0; i < 8; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};
const knobs = () => (window as unknown as { __cfStoriesMock: { knobs: Record<string, unknown> } }).__cfStoriesMock.knobs;
const retry = () => Array.from(host.querySelectorAll<HTMLButtonElement>(".st-error button")).find((b) => b.textContent!.includes("Try"));

beforeEach(async () => {
  localStorage.clear();
  resetWorkspaceMemory();
  forgetDashboards();
  forgetOnboarding();
  forgetLoaded();
  setMockLatency(0);
  setStoriesApi(mockStoriesApi());
  knobs().dashboardDown = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <ToastProvider>
        <DashboardScreen ws="stories" page={{ name: "dashboard" }} />
      </ToastProvider>,
    ),
  );
  await settle();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  knobs().dashboardDown = false;
  setStoriesApi(null);
});

describe("the Dashboard's Try again", () => {
  it("shows it is trying, stays when the load fails again, and brings the page once it works", async () => {
    expect(retry()!.textContent).toBe("Try again");

    act(() => retry()!.click());
    expect(retry()!.textContent).toBe("Trying…");
    expect(retry()!.getAttribute("aria-disabled")).toBe("true");
    expect(retry()!.disabled).toBe(false);
    await settle();
    expect(retry()!.textContent).toBe("Try again");
    expect(retry()!.querySelector(".press-label.is-error")).not.toBeNull();

    knobs().dashboardDown = false;
    act(() => retry()!.click());
    await settle();
    expect(host.querySelector(".st-error")).toBeNull();
    expect(host.querySelector(".st-tiles")).not.toBeNull();
  });
});

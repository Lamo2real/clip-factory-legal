import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildPeopleNumbers } from "../src/api/mock/peopleNumbers.ts";
import { forgetLoaded } from "../src/lib/hooks.ts";
import { match } from "../src/lib/router.ts";
import { StatsPage } from "../src/screens/stats/StatsPage.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let member = false;
vi.mock("../src/app/session.tsx", async (orig) => ({
  ...(await orig<object>()),
  useSessionIfAny: () => (member ? { me: { role: "member" } } : null),
}));
const AT = Date.parse("2026-12-25T12:00:00Z");
const getPeopleNumbers = vi.fn(async () => buildPeopleNumbers("few", AT));
vi.mock("../src/api/index.ts", async (orig) => ({ ...(await orig<object>()), api: () => ({ getPeopleNumbers }) }));

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  forgetLoaded();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  getPeopleNumbers.mockClear();
  member = false;
});

const show = () => act(async () => root.render(<StatsPage page="people" />));

it("is the page at /stats/people", () => {
  expect(match("/stats/people")).toEqual({ name: "stats", page: "people" });
});

it("shows counts first, with no percent for a few people", async () => {
  await show();
  expect(host.querySelector("h1")?.textContent).toBe("Your users");
  expect(host.textContent).toContain("+2 vs the 28 days before");
  expect(host.textContent).toContain("8 accounts in total.");
  expect(host.textContent).toContain("6 opened it since 25 Dec.");
  expect(host.textContent).toContain("3 of 7");
  expect(host.textContent).toContain("Biggest drop");
  expect(host.textContent).toContain("so far");
  expect(host.textContent).not.toMatch(/%|NaN|Infinity/);
  expect(host.querySelector('a[href="/stats"]')).not.toBeNull();
});

it("says there is no earlier data instead of a number", async () => {
  const data = buildPeopleNumbers("few", AT);
  getPeopleNumbers.mockResolvedValueOnce({ ...data, active: { now: 5, before: null }, changes: { ...data.changes, stopped: null, cameBack: null } });
  await show();
  expect(host.querySelector(".sx-change")?.textContent).toBe("No earlier data yet");
});

it("has an empty state that leads to People", async () => {
  getPeopleNumbers.mockResolvedValueOnce(buildPeopleNumbers("none", AT));
  await show();
  expect(host.textContent).toContain("No users yet");
  expect(host.querySelector('a[href="/settings/app/users"]')).not.toBeNull();
});

it("is never shown to a member", async () => {
  member = true;
  await show();
  expect(host.textContent).toContain("Only the owner can see Statistics");
  expect(getPeopleNumbers).not.toHaveBeenCalled();
});

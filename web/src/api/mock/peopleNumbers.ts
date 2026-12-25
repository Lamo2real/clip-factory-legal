// GET /v1/stats/people ("Your users", §126) in memory: fixtures for the pretend app only. Tests and screenshots pick
// with window.__cfMock.peopleNumbers.setScenario("none" | "few" | "many"), kept in sessionStorage "cf-mock-people".
import { ApiError } from "../errors.ts";
import type { Api, PeopleNumbers } from "../types.ts";

export type PeopleScenario = "none" | "few" | "many";
const KEY = "cf-mock-people";
const SCENARIOS: readonly PeopleScenario[] = ["none", "few", "many"];

const monthBack = (now: number, back: number) => {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
};

export function buildPeopleNumbers(scenario: PeopleScenario, now: number): PeopleNumbers {
  const months = (counts: number[]) => Array.from({ length: 12 }, (_, i) => ({ month: monthBack(now, 11 - i), count: counts[i - (12 - counts.length)] ?? 0 }));
  const path = (signedUp: number, connected: number, made: number, posted: number) => [
    { key: "signedUp" as const, count: signedUp },
    { key: "connected" as const, count: connected },
    { key: "made" as const, count: made },
    { key: "posted" as const, count: posted },
  ];
  const cohorts = (rows: [number, number[]][]) => rows.map(([size, cells]) => ({ month: monthBack(now, cells.length - 1), size, cells }));
  const base = { generatedAt: new Date(now).toISOString(), trackedSince: "2026-12-25", unread: 0 };
  if (scenario === "none")
    return {
      ...base,
      accounts: 0,
      active: { now: 0, before: null },
      opened: 0,
      newThisMonth: 0,
      newLastMonth: 0,
      activated: { done: 0, of: 0 },
      aiCost: { dollars: 0, perActive: null },
      months: months([]),
      path: path(0, 0, 0, 0),
      cohorts: [],
      results: { videos: 0, clips: 0, posts: 0, views: 0, failed: 0 },
      changes: { stopped: null, cameBack: null, leftList: 0, deleted: 0 },
    };
  if (scenario === "few")
    return {
      ...base,
      accounts: 8,
      active: { now: 5, before: 3 },
      opened: 6,
      newThisMonth: 3,
      newLastMonth: 5,
      activated: { done: 3, of: 7 },
      aiCost: { dollars: 14.6, perActive: 2.92 },
      months: months([5, 3]),
      path: path(8, 6, 5, 3),
      cohorts: cohorts([
        [5, [4, 3]],
        [3, [2]],
      ]),
      results: { videos: 19, clips: 112, posts: 46, views: 12840, failed: 2 },
      changes: { stopped: 1, cameBack: 0, leftList: 1, deleted: 0 },
    };
  return {
    ...base,
    accounts: 214,
    active: { now: 96, before: 81 },
    opened: 131,
    newThisMonth: 31,
    newLastMonth: 44,
    activated: { done: 38, of: 97 },
    aiCost: { dollars: 412.35, perActive: 4.3 },
    months: months([3, 5, 8, 11, 9, 14, 18, 22, 27, 34, 44, 31]),
    path: path(214, 158, 121, 87),
    cohorts: cohorts([
      [27, [19, 14, 12, 11, 10, 9]],
      [22, [17, 12, 10, 9, 8]],
      [34, [25, 18, 16, 13]],
      [27, [20, 15, 11]],
      [44, [33, 22]],
      [31, [21]],
    ]),
    results: { videos: 1240, clips: 8930, posts: 5120, views: 2_450_000, failed: 37 },
    changes: { stopped: 19, cameBack: 8, leftList: 12, deleted: 6 },
  };
}

export function peopleNumbersApi(opts: { delay: () => Promise<void>; member: () => boolean }) {
  const load = (): PeopleScenario => {
    try {
      const kept = sessionStorage.getItem(KEY) as PeopleScenario;
      return SCENARIOS.includes(kept) ? kept : "few";
    } catch {
      return "few";
    }
  };
  const api: Pick<Api, "getPeopleNumbers"> = {
    async getPeopleNumbers() {
      await opts.delay();
      if (opts.member()) throw new ApiError(403, "owner_only", "Only the owner can do that.");
      return buildPeopleNumbers(load(), Date.now());
    },
  };
  return { api, controls: { setScenario: (s: PeopleScenario) => sessionStorage.setItem(KEY, s), scenario: load } };
}

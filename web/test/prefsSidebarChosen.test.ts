// CONTRACTS §100.3 N4: only a fold saved before the size-based menu counts as the owner's own choice. setPrefs saves the
// whole object, so a stored `sidebarCollapsed: false` that rode along with another setting must not stop the rail.
import { afterEach, describe, expect, it, vi } from "vitest";

async function readWith(stored: Record<string, unknown>) {
  localStorage.setItem("cf.prefs", JSON.stringify(stored));
  vi.resetModules();
  const { getPrefs } = await import("../src/lib/prefs.ts");
  return getPrefs();
}

afterEach(() => localStorage.clear());

describe("sidebarChosen from older saves", () => {
  it("an open menu saved with another setting is not a choice", async () => {
    expect((await readWith({ soundEnabled: false, sidebarCollapsed: false })).sidebarChosen).toBe(false);
  });
  it("a saved fold is his choice", async () => {
    expect((await readWith({ sidebarCollapsed: true })).sidebarChosen).toBe(true);
  });
  it("an explicit choice wins", async () => {
    expect((await readWith({ sidebarCollapsed: false, sidebarChosen: true })).sidebarChosen).toBe(true);
  });
  it("nothing saved is no choice", async () => {
    expect((await readWith({})).sidebarChosen).toBe(false);
  });
});

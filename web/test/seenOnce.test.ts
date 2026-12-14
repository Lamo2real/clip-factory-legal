// seenOnce (lib/seenOnce.ts, §79): true the first time ever for a key, false after; kept as cf.seen.<key>; when
// storage refuses, once per visit from memory.
import { afterEach, describe, expect, it, vi } from "vitest";
import { seenOnce, wasSeen } from "../src/lib/seenOnce.ts";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("seenOnce", () => {
  it("is true once, then false, and stores cf.seen.<key>", () => {
    expect(wasSeen("a")).toBe(false);
    expect(seenOnce("a")).toBe(true);
    expect(localStorage.getItem("cf.seen.a")).toBe("1");
    expect(wasSeen("a")).toBe(true);
    expect(seenOnce("a")).toBe(false);
    expect(seenOnce("b")).toBe(true);
  });

  it("a key stored on an earlier visit is already seen", () => {
    localStorage.setItem("cf.seen.old", "1");
    expect(seenOnce("old")).toBe(false);
  });

  it("falls back to memory when storage refuses", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("no storage");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("no storage");
    });
    expect(seenOnce("private")).toBe(true);
    expect(seenOnce("private")).toBe(false);
  });

  it("leaves the older keys alone", () => {
    localStorage.setItem("cf.viral.celebrated", "[]");
    seenOnce("x");
    expect(localStorage.getItem("cf.viral.celebrated")).toBe("[]");
  });
});

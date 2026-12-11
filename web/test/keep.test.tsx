// What each screen showed last, kept on the device between launches (docs/CONTRACTS.md §72).
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const s3 = (date: string, ttl: number) =>
  `https://media.s3.eu-north-1.amazonaws.com/c/cover.jpg?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Date=${date}&X-Amz-Expires=${ttl}&X-Amz-Signature=abc`;

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});
afterEach(() => localStorage.clear());

describe("keep", () => {
  it("knows when a presigned link has run out (S3 and CloudFront)", async () => {
    const { linkExpired } = await import("../src/lib/keep.ts");
    const at = Date.UTC(2026, 11, 11, 12, 0, 0);
    expect(linkExpired(s3("20261211T110000Z", 3600), at)).toBe(true);
    expect(linkExpired(s3("20261211T113000Z", 3600), at)).toBe(false);
    // Within a minute of running out counts as run out.
    expect(linkExpired(s3("20261211T110030Z", 3600), at)).toBe(true);
    expect(linkExpired(`https://d1.cloudfront.net/a.jpg?Expires=${at / 1000 - 5}&Signature=x`, at)).toBe(true);
    expect(linkExpired(`https://d1.cloudfront.net/a.jpg?Expires=${at / 1000 + 600}&Signature=x`, at)).toBe(false);
    expect(linkExpired("https://example.com/plain.jpg", at)).toBe(false);
    expect(linkExpired("X-Amz-Date=20200101T000000Z&X-Amz-Expires=1", at)).toBe(false);
  });

  it("drops run-out links as it reads, and keeps everything else", async () => {
    const { parseKept } = await import("../src/lib/keep.ts");
    const at = Date.UTC(2026, 11, 11, 12, 0, 0);
    const old = s3("20261211T100000Z", 3600);
    const fresh = s3("20261211T115000Z", 3600);
    const text = JSON.stringify({ clips: [{ clipId: "a", coverUrl: old, videoUrl: fresh, title: "Hi" }], pics: [old, fresh] });
    const out = parseKept<{ clips: Record<string, unknown>[]; pics: (string | null)[] }>(text, at);
    expect(out.clips[0]).toEqual({ clipId: "a", videoUrl: fresh, title: "Hi" });
    expect("coverUrl" in out.clips[0]!).toBe(false);
    expect(out.pics).toEqual([null, fresh]);
  });

  it("writes a moment later or when the app goes away, under this build only, and forgets on clear", async () => {
    vi.useFakeTimers();
    try {
      const { keepRead, keepWrite, keepClear, MAX_KEPT } = await import("../src/lib/keep.ts");
      keepWrite("load:jobs\u0000", { jobs: [1, 2] });
      expect(keepRead("load:jobs\u0000")).toBeUndefined();
      await vi.advanceTimersByTimeAsync(500);
      expect(keepRead("load:jobs\u0000")).toEqual({ jobs: [1, 2] });

      keepWrite("big", "x".repeat(MAX_KEPT + 1));
      keepWrite("small", 1);
      window.dispatchEvent(new Event("pagehide"));
      expect(keepRead("big")).toBeUndefined();
      expect(keepRead("small")).toBe(1);

      localStorage.setItem("cf.workspace", "{}");
      keepClear();
      expect(keepRead("load:jobs\u0000")).toBeUndefined();
      expect(keepRead("small")).toBeUndefined();
      expect(localStorage.getItem("cf.workspace")).toBe("{}"); // never other settings
    } finally {
      vi.useRealTimers();
    }
  });

  it("after sign-out keeps nothing until the next sign-in, and tells the parts with their own copy", async () => {
    const { keepRead, keepWrite, keepStop, keepStart, onForget } = await import("../src/lib/keep.ts");
    let forgot = 0;
    onForget(() => forgot++);
    keepWrite("me", { a: 1 });
    keepStop();
    expect(forgot).toBe(1);
    // An answer that lands after sign-out is not kept.
    keepWrite("dashboard:ws1", { late: true });
    window.dispatchEvent(new Event("pagehide"));
    expect(keepRead("me")).toBeUndefined();
    expect(keepRead("dashboard:ws1")).toBeUndefined();
    keepStart();
    keepWrite("me", { b: 2 });
    window.dispatchEvent(new Event("pagehide"));
    expect(keepRead("me")).toEqual({ b: 2 });
  });

  it("drops what an earlier build kept", async () => {
    localStorage.setItem("cf.keep:an-old-build:me", "{}");
    await import("../src/lib/keep.ts");
    expect(localStorage.getItem("cf.keep:an-old-build:me")).toBeNull();
  });
});

describe("useLoad keeps what it showed for the next launch", () => {
  function mount(Comp: () => null) {
    const host = document.createElement("div");
    const root = createRoot(host);
    return { root, render: () => act(async () => root.render(<Comp />)) };
  }

  it("shows the last launch's data at once, then the fresh answer", async () => {
    // First launch: the screen loads and its answer is kept.
    {
      const { useLoad } = await import("../src/lib/hooks.ts");
      const seen: (string | null)[] = [];
      function Screen() {
        seen.push(useLoad(async () => "first", "", "screen").data);
        return null;
      }
      const m = mount(Screen);
      await m.render();
      expect(seen.at(-1)).toBe("first");
      window.dispatchEvent(new Event("pagehide"));
      m.root.unmount();
    }
    // Next launch (fresh modules, the same storage): the first render already has it, before any answer.
    vi.resetModules();
    const { useLoad, forgetLoaded } = await import("../src/lib/hooks.ts");
    let release: (v: string) => void = () => undefined;
    const seen: (string | null)[] = [];
    function Screen() {
      seen.push(useLoad(() => new Promise<string>((r) => (release = r)), "", "screen").data);
      return null;
    }
    const m = mount(Screen);
    await m.render();
    expect(seen[0]).toBe("first");
    await act(async () => release("second"));
    expect(seen.at(-1)).toBe("second");

    // Sign-out forgets it on the device too.
    m.root.unmount();
    forgetLoaded();
    vi.resetModules();
    const again = await import("../src/lib/hooks.ts");
    const after: (string | null)[] = [];
    function Later() {
      after.push(again.useLoad(() => new Promise<string>(() => undefined), "", "screen").data);
      return null;
    }
    await mount(Later).render();
    expect(after[0]).toBeNull();
  });

  it("keeps nothing for a load without a cache name", async () => {
    const { useLoad } = await import("../src/lib/hooks.ts");
    function Screen() {
      useLoad(async () => "secret-ish", "k");
      return null;
    }
    await mount(Screen).render();
    window.dispatchEvent(new Event("pagehide"));
    expect(Object.keys(localStorage).filter((k) => k.startsWith("cf.keep:"))).toEqual([]);
  });
});

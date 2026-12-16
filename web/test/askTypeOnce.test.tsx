// Ask's placeholder types itself in once (features/help/AskBits.tsx useTypedOnce, CONTRACTS §100.7): 40 ms a
// character the first time this session, the whole words at once after that and under calm motion.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TYPE_MS } from "../src/features/help/AskBits.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// "Seen this session" lives in sessionStorage and the module's memory, so each test loads the hook afresh.
let useTypedOnce: (full: string) => string;
function Field({ text }: { text: string }) {
  return <textarea placeholder={useTypedOnce(text)} />;
}
/** One character at a time: each step is its own timer, set after the render before it. */
const tick = (chars: number) => {
  for (let i = 0; i < chars; i++) act(() => void vi.advanceTimersByTime(TYPE_MS));
};

let host: HTMLDivElement;
let root: Root;
const shown = () => host.querySelector("textarea")!.placeholder;
beforeEach(async () => {
  vi.useFakeTimers();
  sessionStorage.clear();
  vi.resetModules();
  ({ useTypedOnce } = await import("../src/features/help/AskBits.tsx"));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  document.documentElement.classList.remove("reduce-motion");
});

describe("Ask's placeholder", () => {
  it("types once at 40 ms a character, then every later open shows it at once", () => {
    act(() => root.render(<Field text="Ask me anything" />));
    expect(shown()).toBe("");
    tick(3);
    expect(shown()).toBe("Ask");
    tick(20);
    expect(shown()).toBe("Ask me anything");
    act(() => root.unmount());
    root = createRoot(host);
    act(() => root.render(<Field text="Ask me anything" />));
    expect(shown()).toBe("Ask me anything");
  });

  it("new words while it types carry on from the part they share", () => {
    act(() => root.render(<Field text="Ask me how to do something" />));
    tick(6);
    expect(shown()).toBe("Ask me");
    act(() => root.render(<Field text="Ask me anything" />));
    expect(shown()).toBe("Ask me");
    tick(20);
    expect(shown()).toBe("Ask me anything");
  });
});

describe("Ask's placeholder under calm motion", () => {
  it("shows the whole words at once (the app's own calm switch)", () => {
    document.documentElement.classList.add("reduce-motion");
    act(() => root.render(<Field text="Ask me anything" />));
    expect(shown()).toBe("Ask me anything");
  });
});

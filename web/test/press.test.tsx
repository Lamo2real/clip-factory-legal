// The motion kit (lib/press.tsx): data-press on the shared buttons, the tap's light, busy / done / error, and the
// send-off. Motion is decoration, so what is pinned here is that it never changes what a tap does, stays inside the
// button, keeps its words honest and does nothing under calm motion.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button, LinkButton } from "../src/components/ui.tsx";
import { installPress, PressLabel, PRESS_DONE_MS, PRESS_ERROR_MS, PRESS_LIGHT_MS, SEND_OFF_MS, sendOff, sendTarget, usePressState } from "../src/lib/press.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let off: () => void;
let osReduce = false;

beforeEach(() => {
  vi.useFakeTimers();
  osReduce = false;
  window.matchMedia = ((q: string) => ({
    matches: q.includes("reduce") ? osReduce : false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof matchMedia;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  off = installPress();
  // press.css's one rule the light leans on (jsdom loads no sheet): a data-press element can hold the light inside it.
  const sheet = document.createElement("style");
  sheet.textContent = "[data-press] { position: relative; }";
  document.body.appendChild(sheet);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  off();
  document.documentElement.classList.remove("reduce-motion");
  document.body.replaceChildren();
  vi.useRealTimers();
});

const button = () => host.querySelector<HTMLButtonElement>("button")!;
const pointer = (el: Element, type: string) => act(() => void el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 4, clientY: 4 })));
const key = (el: Element, k: string) => act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
/** jsdom lays nothing out: give an element a box. */
const box = (el: Element, x: number, width = 100) =>
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue({ x, y: 10, left: x, top: 10, right: x + width, bottom: 50, width, height: 40, toJSON: () => ({}) } as DOMRect);

describe("data-press on the shared buttons", () => {
  it("is strong on a main button, plain elsewhere, and the caller can say otherwise", () => {
    act(() =>
      root.render(
        <>
          <Button variant="primary">Make clips</Button>
          <Button>Later</Button>
          <LinkButton href="/jobs" variant="action">
            Jobs
          </LinkButton>
          <Button data-press="strong">Keep</Button>
        </>,
      ),
    );
    expect(Array.from(host.querySelectorAll("[data-press]"), (el) => el.getAttribute("data-press"))).toEqual(["strong", "", "strong", "strong"]);
  });
});

describe("the tap", () => {
  const render = (props: { disabled?: boolean; onClick?: () => void } = {}) => act(() => root.render(<Button {...props}>Save</Button>));

  it("lights the button from the tap, marks it pressed until the release, and leaves its words alone", () => {
    const onClick = vi.fn();
    render({ onClick });
    pointer(button(), "pointerdown");
    expect(button().hasAttribute("data-pressed")).toBe(true);
    expect(button().querySelector(".press-light[aria-hidden='true'] > .press-light__spot")).not.toBeNull();
    expect(button().textContent).toBe("Save");
    pointer(button(), "pointerup");
    expect(button().hasAttribute("data-pressed")).toBe(false);
    act(() => void button().click());
    expect(onClick).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(PRESS_LIGHT_MS));
    expect(button().querySelector(".press-light")).toBeNull();
  });

  it("a second tap starts afresh: never two lights", () => {
    render();
    pointer(button(), "pointerdown");
    pointer(button(), "pointerup");
    pointer(button(), "pointerdown");
    expect(button().querySelectorAll(".press-light")).toHaveLength(1);
  });

  it("a press that turns into a scroll takes its light back", () => {
    render();
    pointer(button(), "pointerdown");
    pointer(button(), "pointercancel");
    expect(button().querySelector(".press-light")).toBeNull();
    expect(button().hasAttribute("data-pressed")).toBe(false);
  });

  it("the keyboard lights it too", () => {
    render();
    key(button(), "Enter");
    expect(button().querySelector(".press-light")).not.toBeNull();
    expect(button().hasAttribute("data-pressed")).toBe(false);
  });

  it("a button that is off does not move", () => {
    render({ disabled: true });
    pointer(button(), "pointerdown");
    expect(button().querySelector(".press-light")).toBeNull();
  });

  it.each(["the system", "the app's switch"])("is still under calm motion (%s)", (by) => {
    if (by === "the system") osReduce = true;
    else document.documentElement.classList.add("reduce-motion");
    render();
    pointer(button(), "pointerdown");
    expect(button().querySelector(".press-light")).toBeNull();
    expect(button().hasAttribute("data-pressed")).toBe(false);
  });

  it("works for a plain button in Clips Funded's pane", () => {
    act(() =>
      root.render(
        <div className="stories-app">
          <button type="button" data-press="">
            Approve
          </button>
        </div>,
      ),
    );
    pointer(button(), "pointerdown");
    expect(button().querySelector(".press-light")).not.toBeNull();
  });
});

describe("usePressState and PressLabel", () => {
  let work: () => Promise<unknown>;
  let run: ReturnType<typeof usePressState>["run"];
  function Save() {
    const press = usePressState();
    run = press.run;
    return (
      <button type="button" onClick={() => void press.run(work)}>
        <PressLabel state={press.state} busy="Saving…" done="Saved">
          Save
        </PressLabel>
      </button>
    );
  }
  const label = () => host.querySelector(".press-label")!;
  const tap = () => act(async () => void button().click());

  it("goes busy, done only once the work says yes, then back", async () => {
    let yes!: () => void;
    work = () => new Promise<void>((resolve) => (yes = resolve));
    act(() => root.render(<Save />));
    expect(label().className).toBe("press-label is-idle");
    // The other words hold their room as attributes, never as text.
    expect([label().getAttribute("data-busy"), label().getAttribute("data-done")]).toEqual(["Saving…", "Saved"]);
    await tap();
    expect(label().classList.contains("is-busy")).toBe(true);
    expect(button().textContent).toBe("Saving…");
    expect(label().querySelector(".press-spinner")).not.toBeNull();
    await act(async () => yes());
    expect(button().textContent).toBe("Saved");
    expect(label().querySelector(".press-tick")).not.toBeNull();
    act(() => void vi.advanceTimersByTime(PRESS_DONE_MS));
    expect(label().classList.contains("is-idle")).toBe(true);
    expect(button().textContent).toBe("Save");
  });

  it.each([
    ["rejects", () => Promise.reject(new Error("no"))],
    ["answers false", () => Promise.resolve(false)],
    [
      "throws",
      () => {
        throw new Error("no");
      },
    ],
  ])("never says done when the work %s", async (_, failing) => {
    work = failing;
    act(() => root.render(<Save />));
    await tap();
    expect(label().classList.contains("is-error")).toBe(true);
    expect(button().textContent).toBe("Save");
    act(() => void vi.advanceTimersByTime(PRESS_ERROR_MS));
    expect(label().classList.contains("is-idle")).toBe(true);
  });

  it("run hands back the work's own answer", async () => {
    act(() => root.render(<Save />));
    let got: unknown;
    await act(async () => {
      got = await run(() => Promise.resolve(7));
    });
    expect(got).toBe(7);
  });
});

describe("sendOff", () => {
  const ends = () => {
    act(() =>
      root.render(
        <>
          <button type="button">Make clips</button>
          <a href="/jobs" data-send-target="jobs">
            Jobs
          </a>
        </>,
      ),
    );
    return [button(), host.querySelector("a")!] as const;
  };

  it("finds only a target that is on screen", () => {
    const [, to] = ends();
    expect(sendTarget("jobs")).toBeNull();
    box(to, 300);
    expect(sendTarget("jobs")).toBe(to);
  });

  it("flies at most three hidden cards, then clears up", () => {
    const [from, to] = ends();
    box(from, 0);
    box(to, 300);
    sendOff(from, to, { cards: 9 });
    const layer = document.querySelector(".press-send")!;
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    expect(layer.querySelectorAll(".press-send__card")).toHaveLength(3);
    act(() => void vi.advanceTimersByTime(SEND_OFF_MS));
    expect(document.querySelector(".press-send")).toBeNull();
  });

  it("does nothing without both ends, unseen ends or motion", () => {
    const [from, to] = ends();
    sendOff(from, null);
    sendOff(null, to);
    sendOff(from, to);
    box(from, 0);
    box(to, 300);
    osReduce = true;
    sendOff(from, to);
    expect(document.querySelector(".press-send")).toBeNull();
  });
});

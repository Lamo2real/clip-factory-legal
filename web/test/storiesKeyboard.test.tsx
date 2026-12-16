// Clips Funded, keyboard use (docs/CONTRACTS.md §95): a pick-one bar (StPick)
// and the chat's Pick are one Tab stop, the arrow keys move and choose, Home and End go to the ends, and a bar that is
// switched off never changes. The reference player's video is named by its title only.
import { act, createRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
HTMLCanvasElement.prototype.getContext = (() => null) as never;

const { StPick } = await import("../src/stories/ui.tsx");
const { Pick } = await import("../src/stories/chat/kit.tsx");
const { RefPlayer } = await import("../src/stories/chat/references/Player.tsx");

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const OPTS = [
  { value: "a", label: "Apple" },
  { value: "b", label: "Banana" },
  { value: "c", label: "Cherry" },
] as const;
type V = (typeof OPTS)[number]["value"];

const radios = () => [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
const stops = () => radios().filter((r) => r.tabIndex === 0);
const chosen = () => radios().find((r) => r.getAttribute("aria-checked") === "true")?.textContent ?? null;
const key = (el: HTMLElement, k: string) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));

function Bar({ start, disabled = false, chat = false }: { start: V | null; disabled?: boolean; chat?: boolean }) {
  const [v, setV] = useState<V | null>(start);
  if (chat) return <Pick label="Fruit" value={v} options={[...OPTS]} onChange={setV} />;
  return <StPick label="Fruit" value={v ?? "a"} options={[...OPTS]} onChange={setV} disabled={disabled} />;
}

describe.each([
  ["StPick", false],
  ["the chat's Pick", true],
])("%s", (_name, chat) => {
  it("is one Tab stop, on the chosen option", async () => {
    await act(async () => root.render(<Bar start="b" chat={chat} />));
    expect(stops()).toHaveLength(1);
    expect(stops()[0]!.textContent).toBe("Banana");
  });

  it("moves and chooses with the arrow keys, round the ends, and Home and End", async () => {
    await act(async () => root.render(<Bar start="a" chat={chat} />));
    radios()[0]!.focus();
    await key(radios()[0]!, "ArrowRight");
    expect(chosen()).toBe("Banana");
    expect(document.activeElement?.textContent).toBe("Banana");
    await key(radios()[1]!, "ArrowDown");
    expect(chosen()).toBe("Cherry");
    await key(radios()[2]!, "ArrowRight");
    expect(chosen()).toBe("Apple");
    await key(radios()[0]!, "ArrowLeft");
    expect(chosen()).toBe("Cherry");
    await key(radios()[2]!, "Home");
    expect(chosen()).toBe("Apple");
    await key(radios()[0]!, "End");
    expect(chosen()).toBe("Cherry");
    expect(stops()).toHaveLength(1);
    expect(stops()[0]!.textContent).toBe("Cherry");
  });
});

it("the chat's Pick with nothing chosen yet puts its Tab stop on the first option", async () => {
  await act(async () => root.render(<Bar start={null} chat />));
  expect(stops().map((s) => s.textContent)).toEqual(["Apple"]);
  expect(chosen()).toBeNull();
});

it("a StPick that is switched off moves nothing", async () => {
  await act(async () => root.render(<Bar start="a" disabled />));
  await key(radios()[0]!, "ArrowRight");
  expect(chosen()).toBe("Apple");
});

it("the reference player's video is named by its title only", async () => {
  const ref = createRef<HTMLVideoElement>();
  await act(async () => root.render(<RefPlayer videoRef={ref} src="https://example.invalid/v.mp4" title="Penguin" />));
  expect(host.querySelector("video")?.getAttribute("aria-label")).toBe("Penguin");
});

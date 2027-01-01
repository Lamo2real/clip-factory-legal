// Which computer runs this account's TikTok helper, remembered from the API's answers (MacHelper.computer) so any
// screen can say "Mac" or "PC" on its first paint. Kept per account on this device.
import { useCallback, useSyncExternalStore } from "react";
import { forComputer, type HelperComputer } from "./computerWords.ts";
import { currentOs } from "./device.ts";
import { local } from "./storage.ts";

const KEY = "cf.helperComputer";
const listeners = new Set<() => void>();
let account = "";

const keyNow = () => `${KEY}.${account}`;

/** Whose helper the words are about (the signed-in account). Called while the session draws, so it tells nobody. */
export function setHelperAccount(userId: string): void {
  account = userId;
}

/** Remembers what the API said about this account's helper. No helper says nothing: what is known stays. */
export function noteHelperComputer(helper: { computer?: HelperComputer } | null | undefined): void {
  if (!helper) return;
  const next = helper.computer ?? "mac";
  if (next === local.get(keyNow())) return;
  local.set(keyNow(), next);
  for (const tell of [...listeners]) tell();
}

/** "mac" until a helper said otherwise. */
export function helperComputer(): HelperComputer {
  return local.get(keyNow()) === "windows" ? "windows" : "mac";
}

/** A TikTok posting text as a person should read it now. */
export function say(text: string): string {
  return forComputer(text, helperComputer());
}

function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
}

/** say(), for a component: it draws again when the helper's computer becomes known or changes. */
export function useSay(): (text: string) => string {
  const computer = useSyncExternalStore(subscribe, helperComputer, helperComputer);
  return useCallback((text: string) => forComputer(text, computer), [computer]);
}

/** null until a helper has checked in. */
function knownComputer(): string | null {
  return local.get(keyNow());
}

/** useSay(), for setting the helper up: before any helper checked in, on a Windows PC it is this PC that gets it. */
export function useSetupSay(): (text: string) => string {
  const known = useSyncExternalStore(subscribe, knownComputer, knownComputer);
  const computer: HelperComputer = known === "windows" || (!known && currentOs() === "windows") ? "windows" : "mac";
  return useCallback((text: string) => forComputer(text, computer), [computer]);
}

/** The computer itself, for a component that needs more than words. */
export function useHelperComputer(): HelperComputer {
  return useSyncExternalStore(subscribe, helperComputer, helperComputer);
}

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, friendlyMessage } from "../api/errors.ts";
import { keepClear, keepRead, keepWrite } from "./keep.ts";

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  /** The last load failed because the thing is gone (404): trying again cannot help. */
  missing: boolean;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (fn: (prev: T | null) => T | null) => void;
}

/**
 * The last result of each cached load (`useLoad`'s `cache` name + key), kept for the life of the page. A page the
 * owner comes back to shows what it showed last at once and refreshes it in the background, so a page change never
 * passes through an empty, see-through skeleton (docs/CONTRACTS.md §20.16). Emptied on sign-out.
 * Each result is also kept on the device (lib/keep.ts, §72), so the first screen after opening the app shows what it
 * showed last time at once, while it loads again.
 */
const lastLoaded = new Map<string, unknown>();
/** Slots loaded from the server during this visit (not only read back from the device). */
const freshNow = new Set<string>();
/** Calls on their way, by name (`shared`), oldest first. */
const flying = new Map<string, Promise<unknown>[]>();
/** When each shared call started, in the order calls start (`ticks`): which of two answers is the newer. */
const startedAt = new WeakMap<Promise<unknown>, number>();
let ticks = 0;
/** While a first load starts: the start of each call it joined (`shared`), so it knows how old its answer is. */
let joining: number[] | null = null;
/** Every mounted `useLoad` of a slot, told when another one's load lands with a newer answer. */
const watchers = new Map<string, Set<(value: unknown, at: number) => void>>();
/** True while a load that must not join a call already on its way is starting (`useLoad`'s reloads). */
let ownCall = false;
/** Calls started for a screen's first load before the screen is here (`startEarly`), with when each started. */
const early = new Map<string, { at: number; call: Promise<unknown> }>();
/** Older than this, a call started early is not handed to a screen (it loads anew): it may predate a change. */
const EARLY_MS = 15_000;
/** Goes up on every forget, so an answer that lands after a sign-out is never remembered. */
let era = 0;

/** Forgets every remembered result, on this device too (sign-out, and between tests). */
export function forgetLoaded(): void {
  lastLoaded.clear();
  freshNow.clear();
  flying.clear();
  early.clear();
  era++;
  keepClear();
}

/** The remembered result of a slot: this visit's, else the one kept on the device from the last launch. */
function remembered<T>(at: string | null): T | null {
  if (at === null) return null;
  if (lastLoaded.has(at)) return lastLoaded.get(at) as T;
  const kept = keepRead<T>(`load:${at}`);
  if (kept === undefined || kept === null) return null;
  lastLoaded.set(at, kept);
  return kept;
}

function remember(at: string, value: unknown): void {
  lastLoaded.set(at, value);
  freshNow.add(at);
  keepWrite(`load:${at}`, value);
}

/**
 * One call at a time per name (§73): a screen that opens while the same call is already on its way (started early by
 * app/warm.ts) gets that call's answer instead of asking the server again. Nothing is kept once the call has landed.
 * A screen's later loads (a live event, Try again, a poll) never join: the call on its way may have been read before
 * the change they load for. Theirs becomes the call others join.
 */
export function shared<T>(name: string, call: () => Promise<T>): Promise<T> {
  const list = flying.get(name);
  // The oldest call on its way answers soonest; a newer one (a live event's reload) reaches every screen of the slot
  // when it lands (`useLoad` tells the others), so joining the oldest never leaves a screen on the older answer.
  const on = list?.[0] as Promise<T> | undefined;
  if (on && !ownCall) {
    joining?.push(startedAt.get(on) ?? 0);
    return on;
  }
  const mine = era;
  const p: Promise<T> = call().finally(() => {
    if (era !== mine) return;
    const left = (flying.get(name) ?? []).filter((c) => c !== p);
    if (left.length) flying.set(name, left);
    else flying.delete(name);
  });
  startedAt.set(p, ++ticks);
  flying.set(name, [...(list ?? []), p]);
  return p;
}

/**
 * Starts a call for a screen that keeps its own state (not `useLoad`) before the screen is here (§73); the screen's
 * first load takes it with `takeEarly` instead of asking again. A call already started under the name is returned.
 */
export function startEarly<T>(name: string, call: () => Promise<T>): Promise<T> {
  const on = early.get(name);
  if (on && Date.now() - on.at < EARLY_MS) return on.call as Promise<T>;
  const p = call();
  p.catch(() => undefined);
  early.set(name, { at: Date.now(), call: p });
  return p;
}

/**
 * The call started early under `name`, once (then it is gone), if it started in the last few seconds. `shared`: for
 * several parts that each read it on their first load (two Review cards of one campaign); it stays until it is old.
 */
export function takeEarly<T>(name: string, { shared = false } = {}): Promise<T> | undefined {
  const on = early.get(name);
  if (!shared) early.delete(name);
  return on && Date.now() - on.at < EARLY_MS ? (on.call as Promise<T>) : undefined;
}

/** Runs `load` as a first load: each `shared` call it joins says when that call started. */
function joinLoad<T>(joined: number[], load: () => Promise<T>): Promise<T> {
  const was = joining;
  joining = joined;
  try {
    return load();
  } finally {
    joining = was;
  }
}

/** Runs `load` so that its `shared` calls start their own request (the flag holds only while `load` starts). */
function ownLoad<T>(load: () => Promise<T>): Promise<T> {
  const was = ownCall;
  ownCall = true;
  try {
    return load();
  } finally {
    ownCall = was;
  }
}

/**
 * Loads a screen's data ahead, into the slot its `useLoad` reads (same `cache` name and key), so the screen opens with
 * it at once (§73). Skipped when this visit already loaded that slot; quiet on failure (the screen loads it itself).
 */
export function prefetch<T>(cache: string, key: string, load: () => Promise<T>): Promise<void> {
  const at = `${cache}\u0000${key}`;
  if (freshNow.has(at)) return Promise.resolve();
  const mine = era;
  return load().then(
    (value) => {
      if (era === mine && !freshNow.has(at)) remember(at, value);
    },
    () => undefined,
  );
}

/**
 * Changes every remembered result of one `cache` name, whatever its key (a caption saved on Review: the list of every
 * job and a job's own list both hold the clip). For a screen that may already be gone when the save lands: its own
 * setData no longer runs then, and coming back must show what was saved, not the text from before.
 */
export function patchLoaded<T>(cache: string, fn: (prev: T) => T): void {
  const prefix = `${cache}\u0000`;
  for (const [at, value] of lastLoaded) if (at.startsWith(prefix)) remember(at, fn(value as T));
}

/**
 * Loads once on mount (and when `key` changes). Errors become a sentence for the screen to show. With `cache`, the
 * last result for the same name and key shows at once while the load runs again.
 */
export function useLoad<T>(load: () => Promise<T>, key: string = "", cache?: string): Loaded<T> {
  const slot = cache === undefined ? null : `${cache}\u0000${key}`;
  const slotRef = useRef(slot);
  slotRef.current = slot;
  const keyRef = useRef(key);
  keyRef.current = key;
  const [data, setRaw] = useState<T | null>(() => remembered<T>(slot));
  const setState = useCallback((next: T | null | ((prev: T | null) => T | null)) => {
    setRaw((prev) => {
      const value = typeof next === "function" ? (next as (prev: T | null) => T | null)(prev) : next;
      const at = slotRef.current;
      if (at !== null) {
        if (value === null) {
          lastLoaded.delete(at);
          keepWrite(`load:${at}`, undefined);
        } else remember(at, value);
      }
      return value;
    });
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;
  const seq = useRef(0);
  /** The first load for this mount and key may take a call already on its way (§73); every later one asks anew. */
  const mayJoin = useRef(true);
  /** How new the answer on screen is (`ticks` when its call started): an older answer never replaces a newer one. */
  const held = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const join = mayJoin.current;
      mayJoin.current = false;
      const now = ++ticks;
      const joined: number[] = [];
      const forKey = keyRef.current;
      const value = await (join ? joinLoad(joined, loadRef.current) : ownLoad(loadRef.current));
      const at = joined.length ? Math.min(...joined) : now;
      // Shown when it is newer than what is on screen, even if a later load has started since (a live event's
      // reload must not throw away the first answer while the screen still has nothing): never for another key.
      if (forKey === keyRef.current && at >= held.current) {
        held.current = at;
        setState(value);
        const slot = slotRef.current;
        if (slot !== null) for (const tell of watchers.get(slot) ?? []) tell(value, at);
      }
      if (mine === seq.current) {
        setError(null);
        setMissing(false);
      }
    } catch (e) {
      if (mine === seq.current) {
        setError(friendlyMessage(e));
        setMissing(e instanceof ApiError && e.code === "not_found");
      }
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [setState]);

  // A new key shows that key's remembered result (or nothing) until its own load lands, never the old key's.
  const shownSlot = useRef(slot);
  if (shownSlot.current !== slot) {
    shownSlot.current = slot;
    held.current = 0;
    if (slot !== null) setRaw(remembered<T>(slot));
  }

  useEffect(() => {
    mayJoin.current = true;
    void reload();
  }, [reload, key]);

  // Another screen's load of the same slot landed with a newer answer (a live event's reload): show it here too.
  useEffect(() => {
    if (slot === null) return;
    const tell = (value: unknown, at: number) => {
      if (at <= held.current) return;
      held.current = at;
      setRaw(value as T);
    };
    const set = watchers.get(slot) ?? new Set();
    set.add(tell);
    watchers.set(slot, set);
    return () => {
      set.delete(tell);
      if (!set.size) watchers.delete(slot);
    };
  }, [slot]);

  const setData = useCallback((fn: (prev: T | null) => T | null) => setState((p) => fn(p)), [setState]);
  return { data, error, missing, loading, reload, setData };
}

/** True once `on` has stayed true for `ms` (a state that normally passes in a moment only counts when it lasts). */
export function useHeld(on: boolean, ms: number): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setHeld(true), ms);
    return () => {
      clearTimeout(timer);
      setHeld(false);
    };
  }, [on, ms]);
  return on && held;
}

/**
 * Calls `tick` every `interval` ms while `active`, pausing while the app is hidden. Failures back off
 * (doubling, up to 30 s or four intervals, never faster than `interval`) so a flaky connection is not hammered;
 * one success resets the pace.
 */
export function usePoll(tick: () => Promise<unknown>, active: boolean, interval = 3000): void {
  const tickRef = useRef(tick);
  tickRef.current = tick;

  useEffect(() => {
    if (!active) return;
    let wait = interval;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    // Only one chain may ever run: a tick still in flight (e.g. a fetch iOS froze in the background) reschedules
    // itself when it finishes, so coming back to the app must not start a second one.
    let inFlight = false;

    const schedule = () => {
      clearTimeout(timer);
      timer = undefined;
      if (!stopped) timer = setTimeout(run, wait);
    };
    const run = async () => {
      timer = undefined;
      if (stopped || inFlight) return;
      if (document.visibilityState === "hidden") return schedule();
      inFlight = true;
      try {
        await tickRef.current();
        wait = interval;
      } catch {
        // Back off after a failure, but never check more often than the normal interval.
        wait = Math.min(Math.max(30_000, interval * 4), wait * 2);
      } finally {
        inFlight = false;
      }
      schedule();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && !inFlight && !stopped) {
        clearTimeout(timer);
        void run();
      }
    };
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, interval]);
}

/** Matches a media query and follows changes. */
export function useMedia(query: string): boolean {
  const get = () => typeof matchMedia === "function" && matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setMatches(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return matches;
}

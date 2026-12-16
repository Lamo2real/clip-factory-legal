// localStorage and sessionStorage that never throw. A private window, a full disk or a blocked storage reads as
// nothing and forgets what it is given: everything kept this way is a nicety (a hint seen, a card closed), so the
// app works the same without it, only it may say a thing once more.

export interface SafeStorage {
  get(key: string): string | null;
  /** Keeps `value` under `key`; null takes the key away. False when nothing could be kept. */
  set(key: string, value: string | null): boolean;
}

function safe(pick: () => Storage): SafeStorage {
  return {
    get(key) {
      try {
        return pick().getItem(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        if (value === null) pick().removeItem(key);
        else pick().setItem(key, value);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** This device's storage (kept across visits). */
export const local = safe(() => localStorage);
/** This tab's storage (kept until the tab closes). */
export const session = safe(() => sessionStorage);

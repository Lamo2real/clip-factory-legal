// Clips Funded's useLoad: the shared loader with Clips Funded's own error sentences (§45: the two apps stay apart).
import { useLoad, type Loaded } from "../lib/hooks.ts";
import { friendlyMessage } from "./api/errors.ts";

export function useStoriesLoad<T>(load: () => Promise<T>, key = "", cache?: string): Loaded<T> {
  return useLoad(load, key, cache, friendlyMessage);
}

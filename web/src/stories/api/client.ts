// The one way Clips Funded screens reach the server (docs/CONTRACTS.md §45.5): storiesApi() returns the in-memory
// mock under VITE_MOCK=1 (npm run dev:mock, Playwright) and the HTTP client otherwise, like web/src/api/index.ts.
// Screens never call fetch themselves. Tests may install their own fake with setStoriesApi().
import { watchWrites } from "../../lib/hooks.ts";
import type { StoriesApi } from "./types.ts";

/** Calls that only read (by name): every other call may change something, so the pages load again (§107). */
const READS = new Set(["dashboard", "storyJobs", "library", "providers", "guidance", "social", "usage", "storage", "macStatus", "makerModels", "tiktokCreatorInfo"]);
const isRead = (name: string): boolean => READS.has(name) || /^(get|list)[A-Z]/.test(name);

let current: StoriesApi | null = null;
let loading: Promise<StoriesApi> | null = null;

export function setStoriesApi(api: StoriesApi | null): void {
  current = api && watchWrites(api, isRead);
  loading = null;
}

export async function loadStoriesApi(): Promise<StoriesApi> {
  if (current) return current;
  if (!loading) {
    loading = (async () => {
      if (import.meta.env.VITE_MOCK === "1") {
        const { mockStoriesApi } = await import("./mock/index.ts");
        current = watchWrites(mockStoriesApi(), isRead);
      } else {
        const { httpStoriesApi } = await import("./http.ts");
        current = watchWrites(httpStoriesApi(), isRead);
      }
      return current;
    })();
  }
  return loading;
}

/** True once the client is loaded (StoriesApp draws its screens from then on). */
export function storiesApiLoaded(): boolean {
  return current !== null;
}

/** The client once loaded (StoriesApp loads it before the first screen renders). */
export function storiesApi(): StoriesApi {
  if (!current) throw new Error("Clips Funded API is not loaded yet");
  return current;
}

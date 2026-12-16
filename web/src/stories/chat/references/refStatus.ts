// A reference video's status in words, one set for every screen that shows it (References, a reference's page and
// Production's reference picker).
import type { ReferenceVideo } from "../../api/types.ts";

export const REF_STATUS: Record<ReferenceVideo["status"], { text: string; tone: "sun" | "coral" | "mint" | "sky" }> = {
  uploading: { text: "Uploading", tone: "sky" },
  fetching: { text: "Getting it…", tone: "sky" },
  fetch_failed: { text: "Didn't arrive", tone: "coral" },
  ready: { text: "Ready to analyze", tone: "sun" },
  analyzing: { text: "Analyzing…", tone: "sky" },
  analyzed: { text: "Analyzed", tone: "mint" },
  failed: { text: "Needs another try", tone: "coral" },
};

/** A status's chip; one this bundle does not know (a newer API, a cached old bundle) shows as `failed`, never a crash. */
export function statusOf(status: string): { text: string; tone: "sun" | "coral" | "mint" | "sky" } {
  return REF_STATUS[status as ReferenceVideo["status"]] ?? REF_STATUS.failed;
}

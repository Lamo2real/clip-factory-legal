// The guide a person with their own developer app reads (docs/CONTRACTS.md §124, §125): the same steps, ids, order and
// titles as the owner's, with the few texts that speak as the owner swapped out.
import type { Platform } from "../api/types.ts";
import { GUIDES } from "./index.ts";
import * as tt from "./tiktok.ts";
import type { GuideStep, SetupGuide } from "./types.ts";

type Change = (step: GuideStep) => Partial<GuideStep>;

const copyWith = (step: GuideStep, values: Record<string, string>) =>
  step.copy?.map((c) => (values[c.label] === undefined ? c : { ...c, value: values[c.label]! }));

const CHANGES: Partial<Record<Platform, Record<string, Change>>> = {
  youtube: {
    "key-branding": () => ({
      ifYouSee: [
        {
          see: "an error about a domain",
          do: "Check you pasted only the domain. Still refused? Stop here and tap Ask.",
        },
      ],
    }),
  },
  tiktok: {
    "key-details": (s) => ({ copy: copyWith(s, { Description: tt.TIKTOK_MEMBER_APP_DESCRIPTION }) }),
    "key-scopes": () => ({
      title: "Add 2 permissions",
      say: [
        "In **Login Kit**, open **Scopes**. Press **Add scopes**.",
        "Tick **video.list** (your views). Press **Add**.",
        "Now these must be there: user.info.basic, video.publish, video.list.",
        "video.upload may be there too. Leave it.",
      ],
    }),
    "key-review": (s) => ({ copy: copyWith(s, { "Review text": tt.TIKTOK_MEMBER_REVIEW_TEXT }) }),
    "public-demo": (s) => ({ copy: copyWith(s, { "Shot list": tt.TIKTOK_MEMBER_DEMO_SHOTS }) }),
    "public-review": (s) => ({ copy: copyWith(s, { "Review text": tt.TIKTOK_MEMBER_REVIEW_TEXT }) }),
    "public-audit": (s) => ({
      copy: copyWith(s, {
        "Organization description": tt.TIKTOK_MEMBER_AUDIT_DESCRIPTION,
        "How you use Direct Post": tt.TIKTOK_MEMBER_AUDIT_DIRECT_POST,
        "How you got the number": tt.TIKTOK_MEMBER_AUDIT_USAGE,
        "Data you store": tt.TIKTOK_MEMBER_AUDIT_DATA,
      }),
    }),
  },
};

export function guideFor(platform: Platform, member: boolean): SetupGuide {
  const guide = GUIDES[platform];
  const changes = member ? CHANGES[platform] : undefined;
  if (!changes) return guide;
  return {
    ...guide,
    parts: guide.parts.map((part) => ({ ...part, steps: part.steps.map((s) => (changes[s.id] ? { ...s, ...changes[s.id]!(s) } : s)) })),
  };
}

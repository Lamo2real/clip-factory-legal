import type { ClipStatus } from "../../api/types.ts";
import { Pill, type Tone } from "../ui.tsx";

const CLIP_STATUS: Record<ClipStatus, { label: string; tone: Tone }> = {
  review: { label: "Needs a look", tone: "vermilion" },
  confirmed: { label: "Uploading", tone: "success" },
  publishing: { label: "Uploading", tone: "success" },
  posted: { label: "Posted", tone: "bone" },
  declined: { label: "Thrown away", tone: "neutral" },
  failed: { label: "Post failed", tone: "warn" },
};

export function ClipStatusPill({ status }: { status: ClipStatus }) {
  const s = CLIP_STATUS[status];
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

// TikTok for a person the owner invited (docs/CONTRACTS.md §110): there is no Connect button. Their own Mac posts, so
// the page is the helper card, and once their Mac has told Clip Factory which TikTok it is, that account.
import { useSay } from "../../../lib/helperComputer.ts";
import type { PlatformSetup } from "../../../api/types.ts";
import { useTikTokMac } from "../TikTokMacBranch.tsx";
import { MacHelperCard } from "../MacHelperCard.tsx";
import { helperLine } from "../../../lib/tiktokMac.ts";

export function MemberTikTok({ setup }: { setup: PlatformSetup }) {
  const { status } = useTikTokMac(true);
  const say = useSay();
  const connected = setup.account.status === "connected" && setup.account.source === "mac";
  const line = status?.helper ? say(helperLine(status.helper)) : null;
  return <MacHelperCard status={connected && line ? `${setup.account.handle ?? "Your TikTok"}: ${line}` : line} />;
}

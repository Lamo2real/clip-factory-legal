// The TikTok helper download a person gets in Settings › TikTok on your Mac (docs/CONTRACTS.md §110). Pure words and
// addresses, so the card, the tests and the docs say the same thing.
import type { DeviceOs } from "./device.ts";

/** The installer in a zip (so the file stays double-clickable), served from the app's own address. */
export const HELPER_ZIP_PATH = "/helper/Clip-Factory-TikTok-Helper.zip";
/** The same installer as one Terminal line. A line typed in Terminal is never stopped by the Mac's file check. */
export const HELPER_TERMINAL_LINE =
  'bash -c "$(curl -fsSL https://raw.githubusercontent.com/Lamo2real/clip-factory-legal/main/mac/tiktok-helper/install-for-me.command)"';

export const HELPER_TITLE = "TikTok posts from your Mac";
export const HELPER_LINE = "Your Mac does the posting. Keep it on and online.";
export const HELPER_STEPS = [
  { title: "Download it", line: "One small file. It needs Google Chrome." },
  { title: "Open it", line: "Find it in Downloads. Double-click Install TikTok on my Mac." },
  { title: "Log in to TikTok", line: "In the window that opens, scan the code with your phone. Then sign in to Clip Factory in its second tab." },
] as const;
export const HELPER_DONE = "That is all. Your Mac checks in within a minute.";
/** Phones, tablets and Linux: kind, and no download button that cannot work. */
export const HELPER_MAC_ONLY = "TikTok needs a Mac or a Windows PC. Phones and Linux can't post it. Open Clip Factory on a Mac or a Windows PC to set it up.";
export const HELPER_MAC_ONLY_SHORT = "Needs a Mac or a Windows PC. Phones can't post TikTok.";

/** Moving to another computer: turns the Mac's helper off and keeps its logins (§130). */
export const HELPER_MAC_OFF_INTRO = "First, on your Mac, paste this in Terminal:";
export const HELPER_MAC_OFF_LINE = '"$HOME/Library/Application Support/Clip Factory TikTok/app/uninstall.sh"';

/** The same helper for a Windows PC (its own zip, beside the Mac's). */
export const HELPER_WINDOWS_ZIP_PATH = "/helper/Clip-Factory-TikTok-Helper-Windows.zip";
export const HELPER_WINDOWS_TITLE = "TikTok posts from your PC";
export const HELPER_WINDOWS_LINE = "Your PC does the posting. Keep it on, awake and online.";
export const HELPER_WINDOWS_STEPS = [
  { title: "Download it", line: "One small file. It needs Google Chrome." },
  { title: "Open it", line: "In Downloads, open the zip. Double-click Install TikTok on my PC." },
  { title: "Log in to TikTok", line: "In the window that opens, scan the code with your phone. Then sign in to Clip Factory in its second tab." },
] as const;
export const HELPER_WINDOWS_DONE = "That is all. Your PC checks in within a minute.";
export const SMARTSCREEN_TITLE = "Windows says it protected your PC?";
export const SMARTSCREEN_STEPS = [
  "That is normal for a helper that is not from the Microsoft Store.",
  "Press More info, then Run anyway.",
] as const;
export const AWAKE_TITLE = "Keep your PC awake";
export const AWAKE_LINE = "Windows Settings, System, Power: set sleep to Never while plugged in.";

/** The one Gatekeeper step, in plain words. */
export const GATEKEEPER_TITLE = "Mac says it can't check the file?";
export const GATEKEEPER_STEPS = [
  "That is normal for a helper that is not from the App Store. Nothing is wrong.",
  "Press Done. Open System Settings, then Privacy & Security.",
  "Scroll down to the message about the file and press Open Anyway.",
  "Or skip all of that: copy this line, paste it in Terminal and press Return.",
] as const;

/** The helper runs on a Mac or a Windows PC. */
export function canRunHelper(os: DeviceOs): boolean {
  return os === "mac" || os === "windows";
}

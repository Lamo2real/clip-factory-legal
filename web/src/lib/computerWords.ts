// The TikTok helper runs on a Mac or a Windows PC. Every text about it is written (and sent by the server, and matched)
// with "Mac"; this one pure function turns what a person SEES into "PC" when the helper runs on Windows. Use it only on
// TikTok posting texts: the Mac app, Content Rewards and the rest of the app keep saying Mac.

export type HelperComputer = "mac" | "windows";

export function forComputer(text: string, computer: HelperComputer): string {
  if (computer !== "windows") return text;
  return (
    text
      // A PC has no Keychain: Windows keeps the login safe.
      .replace(/\b([Kk]ept) in (your|the) Mac's Keychain\b/g, "$1 safe on $2 PC")
      .replace(/\bMac's Keychain\b/g, "PC")
      .replace(/\b(your|my|this|the|a) Mac\b/gi, "$1 PC")
  );
}

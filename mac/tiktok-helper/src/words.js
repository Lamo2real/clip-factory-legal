// 1.5.0: everything inside the helper, on the wire and stored by Clip Factory keeps saying "Mac" (reasons are matched
// by their text). Only what a person sees on a Windows computer says "PC".

/** ``text`` as a person reads it on this computer. A clip's own words (in “ ”) are never changed. */
export function forPerson(text, platform = process.platform) {
  const s = String(text ?? "");
  if (platform !== "win32") return s;
  return s
    .split(/(“[^”]*”)/)
    .map((part, i) => (i % 2 ? part : part.replace(/\bMac\b/g, "PC")))
    .join("");
}

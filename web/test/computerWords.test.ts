// The TikTok helper on a Windows PC (lib/computerWords.ts, lib/helperComputer.ts): what a person reads says PC, while
// everything sent and matched keeps saying Mac.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MacHelperCard } from "../src/screens/settings/MacHelperCard.tsx";
import { forComputer } from "../src/lib/computerWords.ts";
import { helperComputer, noteHelperComputer, say, setHelperAccount } from "../src/lib/helperComputer.ts";
import { HELPER_WINDOWS_ZIP_PATH, HELPER_ZIP_PATH } from "../src/lib/tiktokHelperDownload.ts";
import { MAC_LOGIN_SAVED } from "../src/lib/tiktokMac.ts";

const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
const on = (ua: string) => vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("forComputer", () => {
  it("leaves a Mac's words alone", () => {
    expect(forComputer("Your Mac posts TikTok", "mac")).toBe("Your Mac posts TikTok");
  });
  it.each([
    ["Your Mac posts TikTok", "Your PC posts TikTok"],
    ["Send these to my Mac", "Send these to my PC"],
    ["Paused on your Mac", "Paused on your PC"],
    ["This Mac needs you. Use a Mac, or the Mac way.", "This PC needs you. Use a PC, or the PC way."],
    ["your Mac's login", "your PC's login"],
    [MAC_LOGIN_SAVED, "Your TikTok login is kept safe on your PC, so your PC logs back in to TikTok by itself."],
    ["Kept in your Mac's Keychain.", "Kept safe on your PC."],
  ])("turns %s", (mac, pc) => {
    expect(forComputer(mac, "windows")).toBe(pc);
  });
});

describe("the helper's computer", () => {
  it("is a Mac until the API says otherwise, and is kept per account", () => {
    on(MAC);
    setHelperAccount("one");
    expect(helperComputer()).toBe("mac");
    noteHelperComputer({ computer: "windows" });
    expect(say("Your Mac")).toBe("Your PC");
    setHelperAccount("two");
    expect(say("Your Mac")).toBe("Your Mac");
    noteHelperComputer({});
    expect(helperComputer()).toBe("mac");
    setHelperAccount("one");
    expect(helperComputer()).toBe("windows");
    // No helper for a moment never takes away what is known.
    noteHelperComputer(null);
    expect(helperComputer()).toBe("windows");
  });
});

describe("the download card", () => {
  const draw = () => renderToStaticMarkup(createElement(MacHelperCard));
  it("offers the Windows download on a Windows PC", () => {
    on(WINDOWS);
    const html = draw();
    expect(html).toContain("TikTok posts from your PC");
    expect(html).toContain("Download for Windows");
    expect(html).toContain(`href="${HELPER_WINDOWS_ZIP_PATH}"`);
    expect(html).toContain("Run anyway");
    expect(html).not.toContain("Terminal");
  });
  it("keeps the Mac's card on a Mac", () => {
    on(MAC);
    const html = draw();
    expect(html).toContain("Download for Mac");
    expect(html).toContain(`href="${HELPER_ZIP_PATH}"`);
  });
});

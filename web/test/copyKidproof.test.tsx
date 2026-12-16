// Kid-proof copy across Clip Factory's screens (docs/CONTRACTS.md §93): the error sentences, the sign-in reset line,
// Ask's Tap words, the TikTok Mac steps, the Private test fold and the ✓ / ✗ drawn as icons.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { errorFromResponse } from "../src/api/errors.ts";
import { Marked } from "../src/components/Marked.tsx";
import { authProblem } from "../src/lib/auth.ts";
import * as help from "../src/features/help/HelpPanel.tsx";
import { MAC_SETUP_STEPS } from "../src/screens/settings/TikTokMacBranch.tsx";
import { PRIVATE_LINE, PRIVATE_WHERE } from "../src/screens/settings/AutoPostBranch.tsx";
import { NOTES_PLACEHOLDER, NOTES_PLACEHOLDER_PHONE } from "../src/screens/home/NewJobForm.tsx";
import { CHECK_YOURSELF_LINES, RULES_PASTE_LINES } from "../src/screens/campaigns/NextStep.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("error sentences", () => {
  it("403 has its own sentence, apart from a 401's sign-in has ended", () => {
    const forbidden = errorFromResponse(403, null);
    expect(forbidden.code).toBe("forbidden");
    expect(forbidden.message).toBe("This account can't do that. Sign in with the right account.");
    expect(errorFromResponse(401, null).code).toBe("unauthorized");
  });

  it("bad_request and not_found say what to do, too_large says pick a smaller one, no 'we' or 'our'", () => {
    expect(errorFromResponse(400, null).message).toBe("Clip Factory couldn't use that. Check what you typed and try again.");
    expect(errorFromResponse(404, null).message).toBe("That isn't here anymore. Go back and pick it again.");
    expect(errorFromResponse(413, null).message).toBe("That file is too big. Pick a smaller one.");
    for (const status of [400, 403, 404, 409, 413, 500, 501]) expect(errorFromResponse(status, null).message).not.toMatch(/\b(we|our|us)\b/i);
  });

  it("the server's own sentence still wins", () => {
    expect(errorFromResponse(403, { error: { code: "forbidden", message: "Not yours." } }).message).toBe("Not yours.");
  });

  it("a password reset never sends him to an administrator", () => {
    expect(authProblem({ name: "PasswordResetRequiredException" })).toBe("Your password has to be reset. Use the new invitation in your email.");
  });
});

describe("Ask and screen words", () => {
  it("Ask says Tap, never Press", () => {
    const words = (Object.values(help) as unknown[]).filter((v): v is string => typeof v === "string");
    expect(words.some((w) => w.includes("Tap Try again"))).toBe(true);
    for (const w of words) expect(w).not.toMatch(/\bPress\b/);
  });

  it("the campaign steps bold the button's whole name", () => {
    expect(CHECK_YOURSELF_LINES[1]).toContain("Tap **I'm in. Read these rules**.");
    expect(RULES_PASTE_LINES[1]).toContain("Tap **Read these rules**.");
  });

  it("the TikTok Mac steps start in the helper's folder", () => {
    expect(MAC_SETUP_STEPS[0]!.type).toMatch(/^cd .*mac\/tiktok-helper$/);
    expect(MAC_SETUP_STEPS.map((s) => s.type).slice(1)).toEqual([
      "./install.sh --no-start",
      'node "$HOME/Library/Application Support/Clip Factory TikTok/app/src/cli.js" setup',
      "./install.sh",
    ]);
  });

  it("the Private test keeps one line that still says only he sees it; the places are in its fold", () => {
    expect(PRIVATE_LINE).toBe("Posts the next clip so only you see it. It leaves Review.");
    expect(PRIVATE_WHERE).toContain("YouTube: Only me");
    expect(PRIVATE_WHERE).toContain("Facebook: a draft");
    expect(PRIVATE_WHERE).toContain("Instagram: not published");
  });

  it("the notes hint is short on a phone", () => {
    expect(NOTES_PLACEHOLDER_PHONE.length).toBeLessThan(NOTES_PLACEHOLDER.length);
    expect(NOTES_PLACEHOLDER_PHONE.length).toBeLessThanOrEqual(30);
  });
});

describe("Marked", () => {
  let host: HTMLElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("draws ✓ and ✗ as icons and keeps the words (and the mark, for screen readers) the same", () => {
    act(() => root.render(<Marked text="Sun 10:00 · “hook”: YouTube ✓ Facebook ✗" />));
    expect(host.querySelector("svg[data-mark='ok']")).not.toBeNull();
    expect(host.querySelector("svg[data-mark='no']")).not.toBeNull();
    expect(host.textContent).toBe("Sun 10:00 · “hook”: YouTube ✓ Facebook ✗");
    expect([...host.querySelectorAll(".sr-only")].map((s) => s.textContent)).toEqual(["✓", "✗"]);
  });

  it("bare hides the glyph without a second icon; words with no mark pass through", () => {
    act(() => root.render(<Marked text="Can get paid ✓ (YouTube says)" bare />));
    expect(host.querySelector("svg")).toBeNull();
    expect(host.textContent).toBe("Can get paid ✓ (YouTube says)");
    act(() => root.render(<Marked text="Sending…" plain={(w) => <b>{w}</b>} />));
    expect(host.innerHTML).toBe("<b>Sending…</b>");
  });
});

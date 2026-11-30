// Ask's pack (docs/CONTRACTS.md §28.2): SETUP_POSTING's `### Sources (checked on …)` lists are library-only. The
// owner text plus the source lists must still be the whole section (nothing silently drops out), each source list
// must be the last part of its section, and every library section keeps an index line Ask can find it by.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const doc = readFileSync(
  join(import.meta.dirname, "..", "..", "docs", "SETUP_POSTING.md"),
  "utf8",
);
const squash = (t: string) => t.replace(/\s+/g, " ").trim();

describe("ask-knowledge: setupPostingSplit", () => {
  it("cuts each Sources list whole, as the last part of its section, and points to it from the owner text", async () => {
    const { setupPostingSplit, sections } =
      await import("../scripts/ask-knowledge.mjs");
    const { owner, sources } = setupPostingSplit(doc);
    expect(sources.length).toBeGreaterThanOrEqual(3);
    const byHeading = new Map(
      sections(doc).map((s: { heading: string; text: string }) => [
        s.heading,
        s.text,
      ]),
    );
    for (const src of sources) {
      expect(src.text.startsWith("### Sources (checked on ")).toBe(true);
      // No owner heading inside the block (it would leave the pack).
      expect(
        src.text
          .split("\n")
          .slice(1)
          .some((l: string) => /^#{1,3} /.test(l)),
      ).toBe(false);
      const parent = byHeading.get(src.heading.split(" · ")[0] ?? "")!;
      expect(parent.endsWith(src.text)).toBe(true);
      expect(owner).toContain(`read_app_doc ${src.id}`);
      // The owner part of the section is in the pack word for word (blank lines and rules aside).
      const before = squash(
        parent
          .slice(0, parent.length - src.text.length)
          .replace(/\n-{3,}\n/g, "\n"),
      );
      expect(squash(owner)).toContain(before);
    }
  });

  it("refuses owner text placed under a Sources list", async () => {
    const { setupPostingSplit } = await import("../scripts/ask-knowledge.mjs");
    const md =
      "## Get paid\n\nOwner text.\n\n### Sources (checked on 1 Jan 2027)\n\n- a link\n\n### More owner text\n\nLost.\n";
    expect(() => setupPostingSplit(md)).toThrow(/after its Sources list/);
  });
});

describe("ask-knowledge: firstLine", () => {
  it("takes the intro's prose, else a table's first data row, a sub-heading or a code line", async () => {
    const { firstLine } = await import("../scripts/ask-knowledge.mjs");
    expect(
      firstLine(
        "## A\n\nContext. Streams can be [ten hours](X.md#a) long, so we read parts.\n",
      ),
    ).toBe("Streams can be ten hours long, so we read parts.");
    // A table first: its first data row, never a sentence from deep inside the section.
    expect(
      firstLine(
        "## 1. Names\n\n| Thing | Value |\n|---|---|\n| Repository | `owner/repo` (public) |\n\nLater prose about something else entirely.\n",
      ),
    ).toBe("Repository · owner/repo (public)");
    expect(
      firstLine(
        "## Functional requirements\n\n### BR-01 Add a video by link\nThe owner can start a job.\n",
      ),
    ).toBe("BR-01 Add a video by link");
    expect(
      firstLine(
        "## 2. Layout\n\n```\n/   GitHub Pages legal site (do not move)\n```\n",
      ),
    ).toBe("/ GitHub Pages legal site (do not move)");
  });

  it("gives every library section an index line, unless the section says almost nothing (adr-110 is one number)", async () => {
    const pack = JSON.parse(
      readFileSync(
        join(
          import.meta.dirname,
          "..",
          "..",
          "api/src/clipfactory_api/ask/knowledge.json",
        ),
        "utf8",
      ),
    );
    const bare = pack.library
      .filter((e: { line: string }) => !e.line)
      .filter((e: { id: string }) => {
        const text = readFileSync(
          join(
            import.meta.dirname,
            "..",
            "..",
            "api/src/clipfactory_api/ask/library",
            `${e.id}.md`,
          ),
          "utf8",
        );
        return squash(text.split("\n").slice(1).join(" ")).length > 40;
      })
      .map((e: { id: string }) => e.id);
    expect(bare).toEqual([]);
  });
});

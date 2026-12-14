import { describe, expect, it } from "vitest";
import { settledMarkdown } from "../src/features/help/settle.ts";

// While Ask streams, half-open markdown waits until it closes (docs/CONTRACTS.md §79, E3).
describe("settledMarkdown", () => {
  it("keeps text with nothing open as it is", () => {
    expect(settledMarkdown("Tap **Upload** to post it.")).toBe("Tap **Upload** to post it.");
    expect(settledMarkdown("See [the guide](https://example.com) and [1].")).toBe("See [the guide](https://example.com) and [1].");
  });

  it("holds back a bold that has not closed", () => {
    expect(settledMarkdown("Tap **Upl")).toBe("Tap");
    expect(settledMarkdown("Tap **Upload** then **Con")).toBe("Tap **Upload** then");
  });

  it("holds back a lone star, but not a list bullet", () => {
    expect(settledMarkdown("It is *very")).toBe("It is");
    expect(settledMarkdown("* one\n* two")).toBe("* one\n* two");
  });

  it("holds back a half link and a half source chip", () => {
    expect(settledMarkdown("Read [the gui")).toBe("Read");
    expect(settledMarkdown("Read [the guide](https://exa")).toBe("Read");
    expect(settledMarkdown("As shown [1")).toBe("As shown");
  });

  it("leaves stars and brackets inside code alone", () => {
    expect(settledMarkdown("Run `a * b [x`")).toBe("Run `a * b [x`");
    expect(settledMarkdown("```\nx = a ** b\n")).toBe("```\nx = a ** b\n");
  });
});

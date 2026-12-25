// "Before you start" at the top of Set up posting (docs/CONTRACTS.md §125 C2): only the places with steps left.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Platform } from "../src/api/types.ts";
import { BeforeYouStart } from "../src/screens/settings/setup/ownKeys.tsx";

const html = (need?: Platform[]) => renderToStaticMarkup(<BeforeYouStart need={need} />);
const names = (markup: string) => [...markup.matchAll(/<strong>([^<]+)<\/strong>/g)].map((m) => m[1]);

describe("Before you start", () => {
  it("names all five places and about 2 hours, Facebook before Instagram", () => {
    expect(html()).toContain("About 2 hours in all. Stop any time.");
    expect(names(html())).toEqual(["YouTube", "Facebook", "Instagram", "TikTok", "X"]);
  });

  it("counts only the places a person sets up step by step", () => {
    expect(html(["facebook", "instagram"])).toContain("About 50 minutes in all. Stop any time.");
    expect(names(html(["facebook", "instagram"]))).toEqual(["Facebook", "Instagram"]);
  });

  it("says nothing with one tap everywhere, or when only TikTok is left (the Mac needs no steps)", () => {
    expect(html([])).toBe("");
    expect(html(["tiktok"])).toBe("");
  });
});

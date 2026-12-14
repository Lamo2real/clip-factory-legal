import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { allSteps, GUIDES, SETUP_ORDER } from "../src/setup/index.ts";
import { CR_GUIDE, CR_PILOT, crAllSteps } from "../src/setup/contentrewards.ts";
import { CR_GETPAID, GETPAID_GUIDES } from "../src/getpaid/index.ts";
import { BANK_GUIDE } from "../src/getpaid/bank.ts";

// docs/SETUP_POSTING.md says the same steps as the app (docs/CONTRACTS.md §17.12): under each platform's heading,
// every step title appears. The docs builder writes that file; until it lands this check waits for it.
const file = join(import.meta.dirname, "..", "..", "docs", "SETUP_POSTING.md");
const present = existsSync(file);

describe.skipIf(!present)("docs/SETUP_POSTING.md matches the in-app steps", () => {
  const text = present ? readFileSync(file, "utf8") : "";
  const lines = text.split("\n");
  // The text under each platform's own heading (a heading line that names the platform), up to the next one.
  const sectionOf = (name: string): string => {
    const heads = lines.map((l, i) => ({ l, i })).filter(({ l }) => /^#{1,3}\s/.test(l));
    const start = heads.find(({ l }) => new RegExp(`^#{1,3}\\s.*\\b${name}\\b`).test(l) && !/Instagram and Facebook/.test(l));
    if (!start) return "";
    const level = /^(#+)/.exec(start.l)![1]!.length;
    const end = heads.find(({ l, i }) => i > start.i && /^(#+)/.exec(l)![1]!.length <= level);
    return lines.slice(start.i, end ? end.i : lines.length).join("\n");
  };

  for (const p of SETUP_ORDER) {
    it(`has every ${GUIDES[p].name} step title under its heading`, () => {
      const section = sectionOf(GUIDES[p].name);
      expect(section, `no heading for ${GUIDES[p].name}`).not.toBe("");
      for (const s of allSteps(GUIDES[p])) expect(section, s.title).toContain(s.title);
    });
  }

  // §38.19 (F writes it): the Content Rewards titles sit under "## Content Rewards", checked once that heading exists.
  const crHeading = lines.some((l) => /^##\s+Content Rewards\b/.test(l));
  it.skipIf(!crHeading)("has every Content Rewards step title under ## Content Rewards", () => {
    const at = lines.findIndex((l) => /^##\s+Content Rewards\b/.test(l));
    const end = lines.findIndex((l, i) => i > at && /^##\s/.test(l));
    const section = lines.slice(at, end < 0 ? lines.length : end).join("\n");
    for (const s of crAllSteps()) expect(section, s.title).toContain(s.title);
  });

  // Word for word (the docs follow the app): each CR_GUIDE part is a "### Part N: {title}" heading, and under it each
  // of its steps is a "#### {title}" heading in the app's order, the numbered setup steps as "#### 1. {title}". The
  // "once" and "each time" go on the line under a heading, never in it.
  it.skipIf(!crHeading)("uses the Content Rewards part and step titles as its headings, word for word", () => {
    const at = lines.findIndex((l) => /^##\s+Content Rewards\b/.test(l));
    const end = lines.findIndex((l, i) => i > at && /^##\s/.test(l));
    const section = lines.slice(at, end < 0 ? lines.length : end);
    const heads = section.flatMap((l) => {
      const m = /^(#{3,4})\s+(.*?)\s*$/.exec(l);
      return m ? [{ level: m[1]!.length, text: m[2]! }] : [];
    });
    const PART = /^Part \d+: /;
    const partAt = (title: string) =>
      heads.findIndex((h) => h.level === 3 && PART.test(h.text) && h.text.replace(PART, "") === title);
    // The #### headings under the ### heading at `start`, up to the next ### one.
    const under = (start: number) => {
      const next = heads.findIndex((h, i) => i > start && h.level === 3);
      return heads.slice(start + 1, next < 0 ? heads.length : next).map((h) => h.text);
    };
    let last = -1;
    for (const part of CR_GUIDE.parts) {
      const start = partAt(part.title);
      expect(start, `### Part N: ${part.title}`).toBeGreaterThan(last);
      last = start;
      const steps = under(start);
      const numbered = part.id === "setup";
      let from = 0;
      part.steps.forEach((s, i) => {
        const want = numbered ? `${i + 1}. ${s.title}` : s.title;
        const found = steps.indexOf(want, from);
        expect(found, `#### ${want} under ### Part N: ${part.title}`).toBeGreaterThanOrEqual(from);
        from = found + 1;
      });
    }
    expect(under(partAt(CR_GUIDE.parts[0]!.title)), `#### ${CR_PILOT.title}`).toContain(CR_PILOT.title);
  });
});

// BR-23: the steps follow each platform's site "as of" the date the guide shows (`checkedOn`). When a guide's date is
// more than 90 days old, CI prints a warning (a GitHub annotation) so someone walks that site again. It never fails:
// the walk is done by hand, and a red check on every PR would not make it happen sooner (CONTRACTS §82).

const STALE_AFTER_DAYS = 90;

/** Each guide whose `checkedOn` (YYYY-MM-DD) is more than STALE_AFTER_DAYS before `today`, with its age in days. */
function staleGuides(guides: readonly { name: string; checkedOn: string }[], today: Date): { name: string; checkedOn: string; days: number }[] {
  const day = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return guides.flatMap((g) => {
    const [y, m, d] = g.checkedOn.split("-").map(Number) as [number, number, number];
    const days = Math.round((day - Date.UTC(y, m - 1, d)) / 86_400_000);
    return days > STALE_AFTER_DAYS ? [{ name: g.name, checkedOn: g.checkedOn, days }] : [];
  });
}

describe("BR-23: a warning when a guide's checked-on date is old", () => {
  const all = [
    ...SETUP_ORDER.map((p) => ({ name: `Set up posting · ${GUIDES[p].name}`, checkedOn: GUIDES[p].checkedOn })),
    { name: `Set up posting · ${CR_GUIDE.name}`, checkedOn: CR_GUIDE.checkedOn },
    ...Object.values(GETPAID_GUIDES).map((g) => ({ name: `Get paid · ${g.name}`, checkedOn: g.checkedOn })),
    { name: `Get paid · ${CR_GETPAID.name}`, checkedOn: CR_GETPAID.checkedOn },
    { name: `Get paid · ${BANK_GUIDE.name}`, checkedOn: BANK_GUIDE.checkedOn },
  ];

  it("every guide has a real YYYY-MM-DD date that is not in the future", () => {
    for (const g of all) {
      expect(g.checkedOn, g.name).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(g.checkedOn)), g.name).toBe(false);
      expect(Date.parse(g.checkedOn), g.name).toBeLessThanOrEqual(Date.now());
    }
  });

  it("counts 90 days as fresh and 91 as old", () => {
    const today = new Date(Date.UTC(2027, 1, 18)); // 18 Feb 2027
    expect(staleGuides([{ name: "a", checkedOn: "2026-11-20" }], today)).toEqual([]); // 90 days
    expect(staleGuides([{ name: "b", checkedOn: "2026-11-19" }], today)).toEqual([{ name: "b", checkedOn: "2026-11-19", days: 91 }]);
  });

  it("warns (never fails) for each guide checked more than 90 days ago", () => {
    for (const g of staleGuides(all, new Date())) {
      const line = `${g.name} was checked on ${g.checkedOn}, ${g.days} days ago. Walk the site again and move its date (BR-23).`;
      // A line that starts with ::warning:: is a GitHub annotation on the run's summary; locally it is just a warning.
      if (process.env.GITHUB_ACTIONS) process.stdout.write(`::warning title=Setup steps are old::${line}\n`);
      else console.warn(line);
    }
    expect(true).toBe(true);
  });
});

// A vehicle's photo picture (docs/CONTRACTS.md §68) shows only inside the app, at the places the owner named: the cast
// cards (Characters, Vehicles), the top of a vehicle's page and its finished design job. Never in CastPreview,
// CarPreview, the cast pickers, Series (its covers or cast), the chat's cards, Design, CarOptions or the design job
// card, so it never looks like what goes into videos, posts or covers. This reads web/src/stories and allows
// `photoPicture` and the VehiclePhoto component only in the files below.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "src", "stories");

const files = (readdirSync(ROOT, { recursive: true }) as string[])
  .filter((f) => /\.(ts|tsx)$/.test(f))
  .map((f) => relative(ROOT, join(ROOT, f)).split(sep).join("/"))
  .sort();

const source = (f: string) => readFileSync(join(ROOT, f), "utf8");

/** The data side (types, the client, the mock) and the three screens that show it, plus the component itself. */
const DATA = (f: string) => f === "api/types.ts" || f === "api/http.ts" || f.startsWith("api/mock/");
const SHOWS = ["preview/VehiclePhoto.tsx", "screens/Characters.tsx", "screens/Cars.tsx", "screens/VehicleDraft.tsx"];

describe("the photo picture stays where the owner named it (§68)", () => {
  it("reads the files", () => {
    expect(files).toContain("preview/CastPreview.tsx");
    expect(files).toContain("preview/VehiclePhoto.tsx");
  });

  it("names photoPicture only in the data files and the screens that show it", () => {
    const where = files.filter((f) => /\bphotoPicture\b/.test(source(f)));
    expect(where.filter((f) => !DATA(f) && !SHOWS.includes(f))).toEqual([]);
    // It is really used where it shows.
    for (const f of SHOWS.slice(1)) expect(where, f).toContain(f);
  });

  it("uses VehiclePhoto only on the cards, the vehicle's page and the job page", () => {
    const users = files.filter((f) => f !== "preview/VehiclePhoto.tsx" && /from\s+["'][./]*(?:preview\/)?VehiclePhoto(?:\.tsx)?["']/.test(source(f)));
    expect(users).toEqual(["screens/Cars.tsx", "screens/Characters.tsx", "screens/VehicleDraft.tsx"]);
  });

  it("never in the shared drawings, pickers, Series, the chat or Design", () => {
    const never = files.filter((f) => /^(preview\/(CastPreview|CarPreview|CharacterPreview)\.tsx|studio\/(CastPicker|Design|CarOptions|VehicleDrafts)\.tsx|screens\/Series\.tsx|chat\/)/.test(f));
    expect(never.length).toBeGreaterThan(5);
    for (const f of never) {
      expect(source(f), f).not.toMatch(/\bphotoPicture\b|\bphotoPick\b|VehiclePhoto/);
    }
  });

  it("is an <img>, never a canvas, and never uses object-view-box (WebKit has none)", () => {
    // The code, not its comments (which say what it never does).
    const c = source("preview/VehiclePhoto.tsx").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    expect(c).toMatch(/<img\b/);
    expect(c).not.toMatch(/<canvas\b|getContext/);
    expect(c).not.toMatch(/object-?view-?box|objectViewBox/i);
  });
});

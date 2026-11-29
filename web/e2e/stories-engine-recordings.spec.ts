// Clips Funded › Engine sounds, the owner's own recordings (docs/CONTRACTS.md §45.54, round 2), in mock mode: a tiny
// .mp4 picked with the picker and a tiny .mov dropped on Your sounds each become their own sound (named from the
// file), show the Reload spark with "Checking your sound…", then "Ready: 900 to 6,000 RPM" with Hear the sweep. The
// videos are e2e/fixtures/engine-idle.mp4 and engine-launch.mov (1 s, 16 × 16, a 110 Hz tone; made with ffmpeg).
// Round 3 (§45.56): a built-in engine replaced with the owner's file (Use my own file instead → Checking your file… →
// Using your file), then put back (Back to the built-in sound asks first).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const FIXTURES = join(import.meta.dirname, "fixtures");

test("a picked .mp4 and a dropped .mov are checked, then ready", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  const page = await ctx.newPage();
  await page.goto("/stories/vehicles/engine-sounds");
  const box = page.locator(".st-eng-box", { has: page.getByRole("heading", { name: "Your sounds" }) });
  await expect(box).toBeVisible({ timeout: 20_000 });
  await expect(box).toContainText("Use your own recordings or free ones. Not from YouTube or TV.");

  // the picker: an .mp4
  await box.locator('input[type="file"]').setInputFiles(join(FIXTURES, "engine-idle.mp4"));

  // the drop zone: a .mov, as a drag from Finder sends it
  const bytes = [...readFileSync(join(FIXTURES, "engine-launch.mov"))];
  await box.evaluate((el, data) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(data)], "engine-launch.mov", { type: "video/quicktime" }));
    for (const type of ["dragenter", "dragover", "drop"]) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: 300, clientY: 300 }));
  }, bytes);

  const row = (name: string) => box.locator(".st-eng-row", { has: page.locator(".st-eng-row__name", { hasText: new RegExp(`^${name}$`) }) });
  for (const name of ["engine idle", "engine launch"]) {
    await expect(row(name)).toContainText("Checking your sound…", { timeout: 15_000 });
    await expect(row(name).locator(".update-bar__spark.is-spinning")).toBeVisible();
  }
  for (const name of ["engine idle", "engine launch"]) {
    await expect(row(name)).toContainText("Ready: 900 to 6,000 RPM", { timeout: 15_000 });
    await expect(row(name).getByRole("button", { name: `Hear the sweep of ${name}` })).toBeVisible();
  }
  // the cursor never changes
  expect(await row("engine idle").getByRole("button", { name: "Hear the sweep of engine idle" }).evaluate((b) => getComputedStyle(b).cursor)).toMatch(/^(auto|default)$/);
  // nothing scrolls sideways
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await ctx.close();
});

test("a built-in engine is replaced with the owner's file, then put back", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  const page = await ctx.newPage();
  await page.goto("/stories/vehicles/engine-sounds");
  const row = page.locator('[data-slot="engine:v8_cross"]');
  await expect(row).toBeVisible({ timeout: 20_000 });

  const chooser = page.waitForEvent("filechooser");
  await row.getByRole("button", { name: "Use my own file instead: V8 muscle" }).click();
  await (await chooser).setFiles(join(FIXTURES, "engine-idle.mp4"));
  await expect(row).toContainText("Using your file: “engine idle”", { timeout: 20_000 });
  // the cursor never changes
  expect(await row.getByRole("button", { name: "Back to the built-in sound: V8 muscle" }).evaluate((b) => getComputedStyle(b).cursor)).toMatch(/^(auto|default)$/);

  await row.getByRole("button", { name: "Back to the built-in sound: V8 muscle" }).click();
  const sheet = page.getByRole("dialog", { name: "Go back to the built-in V8 muscle?" });
  await expect(sheet).toContainText("Your file stays in Your sounds.");
  await sheet.getByRole("button", { name: "Go back" }).click();
  await expect(row).not.toContainText("Using your file", { timeout: 10_000 });
  // the file is still one of Your sounds
  await expect(page.locator(".st-eng-row__name", { hasText: /^engine idle$/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
  await ctx.close();
});

import { expect, test, type Page } from "@playwright/test";
import { settle } from "./helpers.ts";

// Split screen on Home (owner request, 2026-12-13): off unless ticked; ticked, Make clips waits for a game and the
// owner's own game video, and the job is sent with splitScreen. Unticked, the job is sent exactly as before.

const LINK = "https://youtu.be/dQw4w9WgXcQ";
type MockWin = Window & { __cfMockLastJob?: { splitScreen?: { game: string; key: string; filename: string } } };

const form = (page: Page) => page.locator("form.newjob");
const makeClips = (page: Page) => form(page).getByRole("button", { name: "Make clips" });
const lastJob = (page: Page) => page.evaluate(() => (window as unknown as MockWin).__cfMockLastJob ?? null);

async function addLink(page: Page) {
  await page.goto("/");
  await settle(page);
  await page.getByLabel("YouTube, Twitch or Kick link").fill(LINK);
  await expect(makeClips(page)).toBeEnabled();
}

test("ticked, Make clips waits for a game and the game video, then sends splitScreen", async ({ page }) => {
  await addLink(page);
  const box = form(page).getByRole("switch", { name: "Split screen" });
  await expect(box).toHaveAttribute("aria-checked", "false");
  await box.click();
  await expect(box).toHaveAttribute("aria-checked", "true");
  await expect(makeClips(page)).toBeDisabled();
  await expect(form(page).locator("[data-split-missing]")).toHaveText("Pick a game.");
  // No game is chosen at first.
  await expect(form(page).getByRole("radiogroup", { name: "Which game?" }).locator(".is-on")).toHaveCount(0);

  await form(page).getByRole("radio", { name: "Subway Surfers" }).check({ force: true });
  await expect(form(page).locator("[data-split-missing]")).toHaveText("Add your game video.");
  await expect(makeClips(page)).toBeDisabled();

  await form(page)
    .locator("[data-split-drop] input[type=file]")
    .setInputFiles({ name: "subway.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(4096) });
  await expect(form(page).locator("[data-split-drop]")).toContainText("subway.mp4", { timeout: 10_000 });
  await expect(form(page).getByRole("button", { name: "Remove" })).toBeVisible({ timeout: 10_000 });
  await expect(form(page).locator("[data-split-missing]")).toHaveCount(0);
  await expect(makeClips(page)).toBeEnabled();

  await makeClips(page).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9A-Z]{26}$/, { timeout: 20_000 });
  const sent = await lastJob(page);
  expect(sent?.splitScreen).toMatchObject({ game: "subway_surfers", filename: "subway.mp4" });
  expect(sent?.splitScreen?.key).toMatch(/^uploads\/mock-owner\//);
  await expect(page.getByText("Split screen · Subway Surfers")).toBeVisible();
});

test("unticked, the job has no splitScreen", async ({ page }) => {
  await addLink(page);
  await expect(form(page).getByRole("switch", { name: "Split screen" })).toHaveAttribute("aria-checked", "false");
  await expect(form(page).getByText("Which game?")).toHaveCount(0);
  await makeClips(page).click();
  await expect(page).toHaveURL(/\/jobs\/[0-9A-Z]{26}$/, { timeout: 20_000 });
  const sent = await lastJob(page);
  expect(sent).not.toBeNull();
  expect(sent).not.toHaveProperty("splitScreen");
});

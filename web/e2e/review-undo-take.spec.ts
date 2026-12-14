import { expect, test, type Page } from "@playwright/test";
import { settle } from "./helpers.ts";

// Review (docs/CONTRACTS.md §82): Upload waits 8 s behind Undo, the owner's own take can be edited on the card, and on
// a phone the decision row (Throw away, Upload) is in reach on the first screen, above the tab bar.

type MockWindow = Window & {
  __cfMock?: { setup: { finish(p: string): void } };
  __cfMockFaults?: { uploadUndoMs?: number };
};

const UPLOAD = /^Upload( to .+)?$/;

async function reviewWithYouTube(page: Page) {
  await page.goto("/");
  await settle(page);
  await page.evaluate(() => {
    localStorage.setItem("cf-upload-to", JSON.stringify(["youtube"]));
    (window as MockWindow).__cfMock!.setup.finish("youtube");
  });
  await page.goto("/review");
  await settle(page);
  // The app's own wait (the mock sends at once unless asked).
  await page.evaluate(() => ((window as MockWindow).__cfMockFaults!.uploadUndoMs = 8000));
}

test.describe("Review: Undo after Upload, your own take, the decision in reach", () => {
  test("Upload, then Undo: nothing goes up and the card comes back", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await reviewWithYouTube(page);
    const first = page.locator(".review-list__item").first();
    const id = await first.getAttribute("id");
    await first.getByRole("button", { name: UPLOAD }).click();
    const toast = page.locator(".toast", { hasText: "Uploading your clip." });
    await expect(toast).toBeVisible();
    await expect(page.locator(`#${id}`)).toHaveCount(0);
    await toast.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator(`#${id}`)).toBeVisible();
    // Past the 8 s: still waiting in Review, and no "Uploading to" ever showed.
    await page.waitForTimeout(8600);
    await expect(page.locator(`#${id}`)).toBeVisible();
    await expect(page.getByText(/^Uploading to /)).toHaveCount(0);
  });

  test("your take: Edit, new words, Save, drawn on the clip", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await reviewWithYouTube(page);
    const withEdit = page.locator(".review-list__item").filter({ has: page.getByRole("button", { name: "Edit your take" }) }).first();
    const card = page.locator(`#${await withEdit.getAttribute("id")}`);
    await card.getByRole("button", { name: "Edit your take" }).click();
    const field = card.locator(".take-edit__field");
    await expect(field).toBeFocused();
    await field.fill("No way");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.locator(".take-edit__why")).toHaveText("Write 4 to 16 words, up to 90 letters, with no # or @.");
    await field.fill("Nobody saw that coming, not even him");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.locator('[data-help="your-take-line"] .user-text')).toHaveText("Nobody saw that coming, not even him");
    await expect(card.getByRole("status").filter({ hasText: "Drawing it…" })).toBeVisible();
    await expect(page.locator(".toast", { hasText: "Your edit is ready." })).toBeVisible();
    await expect(card.getByRole("button", { name: "Edit your take" })).toBeVisible();
  });

  test("on a phone, Throw away and Upload are on the first screen, above the tab bar", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await reviewWithYouTube(page);
    const first = page.locator(".review-card").first();
    const bar = await page.locator(".tabbar").boundingBox();
    expect(bar).not.toBeNull();
    for (const name of [UPLOAD, "Throw away"]) {
      const box = await first.getByRole("button", { name }).boundingBox();
      expect(box, String(name)).not.toBeNull();
      expect(box!.y, `${String(name)} starts on screen`).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height, `${String(name)} ends above the tab bar`).toBeLessThanOrEqual(bar!.y);
    }
    // The clip is never taller than 62 % of the screen.
    const player = await first.locator(".player").boundingBox();
    expect(player!.height).toBeLessThanOrEqual(812 * 0.62 + 1);
  });
});

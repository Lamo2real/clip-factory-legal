import { expect, test } from "@playwright/test";
import { findOverflow, settle } from "./helpers.ts";

// Make more like a hit (docs/CONTRACTS.md §77), against the mock: Home shows "A hit!" with the hits, "See it" opens
// Review at the one more like it ("Like your hit"), and the Settings switch saves.

test("Home shows the hits; See it opens Review at the clip like the hit", async ({ page }) => {
  await page.goto("/");
  await settle(page);
  const tile = page.locator("[data-help='home-viral']");
  await expect(tile.getByRole("heading", { name: "A hit!" })).toBeVisible();
  const rows = tile.locator(".hits-tile__row");
  await expect(rows).toHaveCount(2);
  const ready = tile.locator(".hits-tile__row[data-state='ready']");
  await expect(ready).toContainText("views on");
  await expect(ready).toContainText("Ready");
  await expect(ready).toContainText("6.2x your normal.");
  await expect(tile.locator(".hits-tile__row[data-state='making']")).toContainText("Making…");
  // At most one small button per hit, never the vermilion one.
  for (const row of await rows.all()) expect(await row.locator(".btn").count()).toBeLessThanOrEqual(1);
  await expect(tile.locator(".btn--action, .btn--primary")).toHaveCount(0);
  expect((await findOverflow(page)).items).toEqual([]);

  await ready.getByRole("link", { name: "See it" }).click();
  await expect(page).toHaveURL(/\/review#clip-/);
  await settle(page);
  const id = new URL(page.url()).hash.slice(1);
  await expect(page.locator(`#${id}`).locator(".review-card__tags")).toContainText("Like your hit");
});

test("Settings › What it learned: the Make more like a hit switch saves", async ({ page }) => {
  await page.goto("/settings/clip-making/learned");
  await settle(page);
  const on = page.getByRole("switch", { name: "Make more like a hit" });
  await expect(on).toHaveAttribute("aria-checked", "true");
  await on.click();
  await expect(page.locator(".toast", { hasText: "Saved." }).first()).toBeVisible();
  await expect(on).toHaveAttribute("aria-checked", "false");
  await on.click();
  await expect(on).toHaveAttribute("aria-checked", "true");
});

import { expect, test } from "@playwright/test";
import { settle } from "./helpers.ts";

// Settings › Clip making › Clips › AI model (docs/DECISIONS.md ADR-42): the owner picks the model that makes the
// clips, from the list in config/models.json, and a finished job says which model made it.

const NAMES = [
  "Claude Fable 5.2",
  "Claude Fable 5.1",
  "Claude Opus 5.6",
  "GPT 6.3 Astra",
  "Claude Opus 5.5",
  "Claude Sonnet 5.5",
  "Claude Haiku 5.5",
];

test("pick the AI model; the one in use is marked", async ({ page }) => {
  await page.goto("/settings/clip-making/clips");
  await settle(page);
  const apple = page.locator("#ai-model");
  await expect(apple.getByRole("heading", { name: "AI model" })).toBeVisible();
  const group = apple.getByRole("radiogroup", { name: "AI model" });
  const radios = group.getByRole("radio");
  await expect(radios).toHaveCount(7);
  for (const [i, name] of NAMES.entries()) await expect(group.locator(".model-pick").nth(i)).toContainText(name);
  // One plain line under each name.
  await expect(group.locator(".model-pick__line")).toHaveCount(7);
  await expect(group.locator(".model-pick").nth(6)).toContainText("Cheapest, fastest");

  // The usual one is in use until the owner picks another.
  await expect(group.getByRole("radio", { name: /Claude Fable 5\.1/ })).toBeChecked();
  await expect(group.locator(".model-pick.is-on")).toContainText("In use");
  await expect(group.locator(".model-pick__mark")).toHaveCount(1);

  // Every row can be tapped, by its radio and by its words, and stays picked.
  for (const [i, name] of NAMES.entries()) {
    const row = group.locator(".model-pick").nth(i);
    const radio = row.getByRole("radio");
    // Another row first, so each tap below is a change.
    const other = group.locator(".model-pick").nth((i + 1) % NAMES.length).getByRole("radio");
    for (const target of [radio, row.getByText(name, { exact: true })]) {
      await other.click();
      await target.scrollIntoViewIfNeeded();
      // A real click where the target is drawn (the radio covers its whole row, so the words are under it).
      const box = (await target.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(radio).toBeChecked();
      await expect(group.locator(".model-pick.is-on")).toContainText(name);
      await expect(group.locator(".model-pick__mark")).toHaveCount(1);
    }
  }
  // The pick is saved: it is still there after leaving the page and coming back.
  await group.locator(".model-pick", { hasText: "GPT 6.3 Astra" }).click();
  await expect(group.getByRole("radio", { name: /GPT 6\.3 Astra/ })).toBeChecked();
  await page.getByRole("link", { name: "Jobs" }).first().click();
  await expect(page).toHaveURL(/\/jobs/);
  await page.goBack();
  await expect(group.getByRole("radio", { name: /GPT 6\.3 Astra/ })).toBeChecked();
  await group.locator(".model-pick", { hasText: "Claude Opus 5.5" }).click();
  await expect(group.getByRole("radio", { name: /Claude Opus 5\.5/ })).toBeChecked();
  await expect(group.locator(".model-pick.is-on")).toContainText("Claude Opus 5.5");
  await expect(group.locator(".model-pick.is-on")).toContainText("In use");
  await expect(group.locator(".model-pick__mark")).toHaveCount(1);
  // The glide slides to the chosen row.
  await expect(group).toHaveClass(/has-glide/);

  // Keyboard: arrows move the choice like any radio group.
  await group.getByRole("radio", { name: /Claude Opus 5\.5/ }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(group.getByRole("radio", { name: /Claude Sonnet 5\.5/ })).toBeChecked();
});

test("a finished job says which model made it", async ({ page }) => {
  await page.goto("/jobs");
  await settle(page);
  await page.getByText("Heist night with the crew", { exact: false }).first().click();
  await settle(page);
  await expect(page.locator(".job-model")).toHaveText("Made with Claude Fable 5.1.");
});

test.describe("on a small phone", () => {
  test.use({ viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true });

  test("the rows fit: no sideways scroll, each row a full tap target", async ({ page }) => {
    await page.goto("/settings/clip-making/clips");
    await settle(page);
    const rows = page.locator("#ai-model .model-pick");
    await expect(rows).toHaveCount(7);
    for (const row of await rows.all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

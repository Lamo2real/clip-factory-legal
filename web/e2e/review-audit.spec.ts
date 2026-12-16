import { expect, test, type Page } from "@playwright/test";
import { goToJobs, settle } from "./helpers.ts";

// Review fixes from the UI audit (docs/CONTRACTS.md §12.4 "Review screen", §17.8).

async function openReview(page: Page) {
  await page.goto("/review");
  await settle(page);
}

const hooks = (page: Page) => page.locator(".review-card__hook").allInnerTexts();

test.describe("at 375px", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("a refused Upload opens the too-long place row, marks it red and names the platform (F006)", async ({ page }) => {
    await openReview(page);
    const card = page.locator(".review-card").first();
    const x = card.locator('[data-place="x"]');
    await x.locator("summary").click();
    await card.getByLabel("X caption").fill("x".repeat(350));
    // Closed again: the row still says it is too long.
    await x.locator("summary").click();
    await expect(x).toHaveClass(/is-over/);
    await expect(x.locator("summary")).toContainText("Too long. Make it shorter.");
    await expect(x).not.toHaveAttribute("open", "");

    await card.getByRole("button", { name: /^Upload( to .+)?$/ }).click();
    await expect(page.getByText("Your X caption is too long. Make it shorter, then tap Upload.")).toBeVisible();
    await expect(x).toHaveAttribute("open", "");
    const box = card.getByLabel("X caption");
    await expect(box).toBeFocused();
    await expect(box).toBeInViewport();
    await expect(box).toHaveAttribute("aria-invalid", "true");
  });

  test("a clip thrown away stays gone when you leave Review and come back inside the Undo time (F007)", async ({ page }) => {
    await openReview(page);
    const first = (await hooks(page))[0]!;
    await page.locator(".review-card").first().getByRole("button", { name: "Throw away" }).click();
    await expect(page.locator(".review-card__hook", { hasText: first })).toHaveCount(0);
    await goToJobs(page);
    await page.locator('a[href="/review"]:visible').first().click();
    await page.waitForURL(/\/review$/);
    await settle(page);
    expect(await hooks(page)).not.toContain(first);
    // Undo still brings it back on this new Review.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator(".review-card__hook", { hasText: first })).toBeVisible();
    await expect(page.locator(".review-card__hook", { hasText: first })).toBeFocused();
  });

  test("Throw away moves the focus to the next card's title, never to the page (F031)", async ({ page }) => {
    await openReview(page);
    const [, second] = await hooks(page);
    const toss = page.locator(".review-card").first().getByRole("button", { name: "Throw away" });
    await toss.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".review-card__hook", { hasText: second! })).toBeFocused();
  });

  test("throwing away the last card moves the focus to the card before it (F031)", async ({ page }) => {
    await openReview(page);
    const all = await hooks(page);
    const toss = page.locator(".review-card").last().getByRole("button", { name: "Throw away" });
    await toss.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".review-card__hook", { hasText: all[all.length - 2]! })).toBeFocused();
  });

  test("arriving from a clip link scrolls there once; Throw away further down does not jump back (F008)", async ({ page }) => {
    await page.goto("/");
    await settle(page);
    await page.locator("a.teaser").first().click();
    await page.waitForURL(/\/review#clip-/);
    await settle(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(200);
    const cards = page.locator(".review-card");
    const count = await cards.count();
    await cards.last().getByRole("button", { name: "Throw away" }).click();
    await expect(cards).toHaveCount(count - 1);
    // The wait is the test: given time, the page has not been pulled back up to the linked clip.
    await page.waitForTimeout(300);
    const y = await page.evaluate(() => scrollY);
    const linked = await page.evaluate(() => document.getElementById(location.hash.slice(1))?.getBoundingClientRect().top ?? null);
    // The page stays near the bottom: the linked clip is not pulled back to the top of the screen.
    expect(linked === null || Math.abs(linked) > 100).toBe(true);
    expect(y).toBeGreaterThan(400);
  });

  test("the source line keeps its link icon beside the words (F035)", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await openReview(page);
    const links = page.locator(".review-card__source");
    for (let i = 0; i < (await links.count()); i++) {
      const row = links.nth(i);
      // The icon is inside the link (or the plain line), so it can never wrap onto a line of its own.
      await expect(row.locator(":scope > svg")).toHaveCount(0);
      await expect(row.locator(".text-link svg, .review-card__source-text svg")).toHaveCount(1);
      const gap = await row.evaluate((el) => {
        const svg = el.querySelector("svg")!.getBoundingClientRect();
        const holder = el.querySelector(".text-link, .review-card__source-text")!.getBoundingClientRect();
        return svg.top - holder.top;
      });
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(40);
    }
  });

  test("a job-filtered Review says it is one job, with the total (F060)", async ({ page }) => {
    await openReview(page);
    const total = await page.locator(".review-card").count();
    await page.locator(".review-card__job").first().click();
    await page.waitForURL(/\/jobs\//);
    await settle(page);
    await page.locator('a[href^="/review?job="]').first().click();
    await page.waitForURL(/\/review\?job=/);
    await settle(page);
    const here = await page.locator(".review-card").count();
    const count = page.locator(".review-count");
    await expect(count).toContainText(/from this job waiting/);
    if (here < total) await expect(count).toContainText(`(${total} in all)`);
    await expect(page.getByText("These clips all come from one job.", { exact: false })).toBeVisible();
  });
});

for (const width of [320, 375, 960, 1024, 1280]) {
  test(`at ${width}px all five place rows are in sight and the actions line up (F021, F028, F034, §36)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openReview(page);
    const card = page.locator(".review-card").first();
    const fit = await card.locator(".place-rows").evaluate((el) => {
      const box = el.getBoundingClientRect();
      const rows = Array.from(el.querySelectorAll(".place-row")).map((t) => t.getBoundingClientRect());
      return { rows: rows.length, inside: rows.every((t) => t.left >= box.left - 1 && t.right <= box.right + 1), over: el.scrollWidth - el.clientWidth };
    });
    expect(fit.rows).toBe(5);
    expect(fit.inside).toBe(true);
    expect(fit.over).toBeLessThanOrEqual(1);
    await expect(card.getByRole("tab")).toHaveCount(0);

    // The decision column is never squeezed: stacked, or at least 400px wide beside the video. On a phone the column
    // is drawn as its parts alone (display: contents, so its Upload row can stay in reach, §94 D1): it is where they are.
    const body = await card.locator(".review-card__body").evaluate((el) => {
      const area = (e: Element): DOMRect[] =>
        getComputedStyle(e).display === "contents" ? Array.from(e.children).flatMap(area) : [e.getBoundingClientRect()].filter((r) => r.width || r.height);
      const parts = area(el);
      return Math.max(...parts.map((r) => r.right)) - Math.min(...parts.map((r) => r.left));
    });
    expect(body).toBeGreaterThanOrEqual(Math.min(400, width - 64));

    // Throw away and Keep: one row, or two rows with the same left edge and width.
    const [a, b] = await Promise.all(
      [card.getByRole("button", { name: "Throw away", exact: true }), card.getByRole("button", { name: /^Upload( to .+)?$/ })].map((b) => b.boundingBox()),
    );
    if (Math.abs(a!.y - b!.y) > 20) {
      expect(Math.abs(a!.x - b!.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(a!.width - b!.width)).toBeLessThanOrEqual(1);
    }
  });
}

test("the shared confirm sheet dims the whole screen, not just the form (F002)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/settings/clip-making/skills/new");
  await settle(page);
  await page.getByLabel("When should Clip Factory use it?").fill("Only on Fridays.");
  await page.getByRole("link", { name: "Cancel" }).click();
  const leave = page.getByRole("dialog", { name: "Leave without saving?" });
  await expect(leave).toBeVisible();
  const box = await page.locator(".sheet-scrim").evaluate((el) => {
    const r = el.getBoundingClientRect();
    const corner = document.elementFromPoint(4, innerHeight - 4);
    return { parent: el.parentElement?.tagName, x: r.x, y: r.y, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, covered: !!corner?.closest(".sheet-scrim") };
  });
  expect(box).toMatchObject({ parent: "BODY", x: 0, y: 0, w: box.vw, h: box.vh, covered: true });
});

// Owner request (2026-12-16, CONTRACTS §101, replacing 2026-11-20's "never sticky"): beside the words the clip stays in
// the middle of the screen while you read its card, from the card's top until the card's end reaches it, then leaves
// with its card and the next card's clip does the same. Narrow cards (phones) stack it under the title, never sticky.
async function videoPlacement(page: Page, n = 0) {
  const card = page.locator(".review-card").nth(n);
  return card.evaluate((c) => {
    const box = (sel: string) => c.querySelector(sel)!.getBoundingClientRect();
    const m = box(".review-card__media");
    const v = box(".player");
    const k = c.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(c).paddingBottom);
    return {
      twoColumns: getComputedStyle(c).gridTemplateColumns.trim().split(/\s+/).length === 2,
      position: getComputedStyle(c.querySelector(".review-card__stick")!).position,
      left: m.x + m.width <= k.x + k.width / 2,
      // How far the clip's centre is from the screen's.
      offScreenCentre: Math.abs(v.top + v.height / 2 - innerHeight / 2),
      cardTop: k.top,
      cardInnerBottom: k.bottom - pad,
      cardHeight: k.height,
      vidTop: v.top,
      vidBottom: v.bottom,
      vidHeight: v.height,
      pageTop: k.top + scrollY,
      headBottom: box(".review-card__head").bottom,
      // On a phone the body is drawn as its parts alone (display: contents, §94 D1): its top is its first part's (the
      // Upload row, pinned above the tab bar, is a later part).
      bodyTop: (() => {
        const area = (e: Element): DOMRect[] =>
          getComputedStyle(e).display === "contents" ? Array.from(e.children).flatMap(area) : [e.getBoundingClientRect()].filter((r) => r.width || r.height);
        return area(c.querySelector(".review-card__body")!)[0]!.top;
      })(),
      mediaTop: m.top,
      mediaBottom: m.bottom,
    };
  });
}

const scrollPage = async (page: Page, y: number) => {
  await page.evaluate((to) => window.scrollTo(0, to), Math.max(0, Math.round(y)));
  await page.waitForTimeout(250);
};

for (const size of [
  { width: 1000, height: 650 },
  { width: 1440, height: 900 },
  { width: 1700, height: 1000 },
]) {
  test(`review at ${size.width}x${size.height}: beside the words the video stays in the middle of the screen through its card`, async ({ page }) => {
    await page.setViewportSize(size);
    await openReview(page);
    const first = await videoPlacement(page);
    if (size.width >= 1700) expect(first.twoColumns).toBe(true);
    if (!first.twoColumns) {
      expect(first.position).toBe("static");
      expect(first.mediaTop).toBeGreaterThanOrEqual(first.headBottom - 1);
      expect(first.mediaBottom).toBeLessThanOrEqual(first.bodyTop + 1);
      return;
    }
    expect(first.left).toBe(true);
    expect(first.position).toBe("sticky");
    // The mock's cards are taller than the screen, so the clip has room to follow.
    expect(first.cardHeight).toBeGreaterThan(size.height);
    // Card top, middle and near its end: the clip is on the screen's centre line and inside its card.
    for (const at of [first.pageTop - 20, first.pageTop + first.cardHeight / 2 - size.height / 2, first.pageTop + first.cardHeight - size.height + 40]) {
      await scrollPage(page, at);
      const p = await videoPlacement(page);
      expect(p.offScreenCentre).toBeLessThanOrEqual(2);
      expect(p.vidTop).toBeGreaterThanOrEqual(p.cardTop);
      expect(p.vidBottom).toBeLessThanOrEqual(p.cardInnerBottom + 1);
    }
    // The handover: the card's end has reached the clip, so it leaves with its card (resting on the card's end, above
    // the screen's centre), never over the next card, whose own clip is still in its place.
    await scrollPage(page, first.pageTop + first.cardHeight - size.height / 3);
    const leaving = await videoPlacement(page);
    const next = await videoPlacement(page, 1);
    expect(Math.abs(leaving.vidBottom - leaving.cardInnerBottom)).toBeLessThanOrEqual(1);
    expect(leaving.vidTop + leaving.vidHeight / 2).toBeLessThan(size.height / 2 - 4);
    expect(leaving.vidBottom).toBeLessThanOrEqual(next.cardTop);
    // Further on, the next card's clip takes over on the centre line.
    await scrollPage(page, next.pageTop + 100);
    const taken = await videoPlacement(page, 1);
    expect(taken.offScreenCentre).toBeLessThanOrEqual(2);
    expect(taken.vidTop).toBeGreaterThanOrEqual(taken.cardTop);
  });
}

test("review at 390x844: the video stays at the top of the card, under its title", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openReview(page);
  const at = await videoPlacement(page);
  expect(at.twoColumns).toBe(false);
  expect(at.position).toBe("static");
  expect(at.mediaTop).toBeGreaterThanOrEqual(at.headBottom - 1);
  expect(at.mediaBottom).toBeLessThanOrEqual(at.bodyTop + 1);
});

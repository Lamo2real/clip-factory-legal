import { chromium } from "playwright";
const b = await chromium.launch({ args: ["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"] });
for (const [vw, vh] of [[1440,900],[1920,1080],[2560,1400]]) {
  const ctx = await b.newContext({ viewport: { width: vw, height: vh }, reducedMotion: "reduce" });
  await ctx.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
  const page = await ctx.newPage();
  await page.goto("http://localhost:5199/stories/ideas");
  await page.locator(".st-studio").first().waitFor({ timeout: 60000 });
  await page.waitForFunction(() => !document.querySelector(".st-studio .st-s-busy"), undefined, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const ids = await page.$$eval("[data-idea]", els => els.map(e => e.getAttribute("data-idea")));
  for (const id of ids) {
    await page.goto("http://localhost:5199/stories/ideas");
    await page.locator(".st-studio").first().waitFor({ timeout: 60000 });
    await page.waitForFunction(() => !document.querySelector(".st-studio .st-s-busy"), undefined, { timeout: 20000 });
    await page.waitForTimeout(1000);
    const btn = page.locator(`[data-idea="${id}"]`).getByRole("button", { name: /^Edit / });
    if (!(await btn.count())) continue;
    await btn.first().click({ force: true });
    await page.waitForTimeout(2500);
    const info = await page.evaluate(() => {
      const li = document.querySelector("li.is-editing"); if (!li) return null;
      const bas = li.querySelector(".st-s-ideaedit__basics"); const r = li.getBoundingClientRect();
      const others = [...document.querySelectorAll(".lg-mirrored")].length;
      return { m: li.classList.contains("lg-mirrored"), w: Math.round(r.width), h: Math.round(r.height), area: Math.round(r.width*r.height), sticky: bas ? getComputedStyle(bas).position : null, basH: bas ? Math.round(bas.getBoundingClientRect().height) : 0, mirroredCount: others };
    });
    console.log(vw, id.slice(-2), JSON.stringify(info));
  }
  await ctx.close();
}
await b.close();

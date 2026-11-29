import { chromium } from "@playwright/test";
const b = await chromium.launch();
const out = {};
for (const vp of [[1440,900],[390,844]]) {
const p = await b.newPage({ viewport: { width: vp[0], height: vp[1] } });
await p.addInitScript(() => localStorage.setItem("cf.storiesPreview", "1"));
for (const path of ["/", "/jobs", "/review", "/library", "/money", "/settings", "/campaigns", "/campaigns/find", "/settings/posting/setup/youtube", "/get-app", "/stories"]) {
  await p.goto("http://localhost:5199" + path);
  await p.waitForTimeout(2500);
  const r = await p.evaluate(() => Array.from(document.querySelectorAll(".lg-mirrored")).map(e => e.tagName.toLowerCase()+"."+[...e.classList].filter(c=>!/^lg-|is-liquid/.test(c)).join(".")));
  for (const n of r) out[n] = (out[n]||new Set()).add(path+"@"+vp[0]);
}
await p.close();
}
for (const [k,v] of Object.entries(out)) console.log(k, [...v].join(" "));
await b.close();

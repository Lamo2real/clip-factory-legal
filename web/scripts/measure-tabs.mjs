#!/usr/bin/env node
// Measures Clip Factory's tab switches in a real browser (Chromium via Playwright), against the mock app.
// Not part of CI. Re-run it before and after a speed fix and compare the medians.
//
//   cd web && npm run dev:mock -- --port 5181            (or: npm run build:mock && npx vite preview --outDir dist-mock --port 5181)
//   node scripts/measure-tabs.mjs --url http://localhost:5181 --runs 5 --latency 30,300 [--trace] [--cold] [--json out.json]
//
// For every viewport (desktop 1440x900, iPhone 393x852 with touch) and every API latency (ms per mock call, set
// through window.__cfMockFaults.latencyMs; the mock's own default is 160 to 420 ms, and 30 ms under Playwright), it
// opens a fresh browser context per run, waits for Home to settle (and, unless --cold, for the app's idle prefetch of
// the tabs' code and first calls), then taps the tabs in turn, twice: round 1 is each tab's first visit, round 2 its
// return visit. Per switch it records, from the pointerdown on the tab:
//   lit      the tapped tab is highlighted (is-active)
//   page     the new page is in place (address changed, the old page gone, no aria-busy skeleton page)
//   content  ...and no skeleton is left in the visible part of the page (its data is drawn)
//   settled  the last layout shift, long task, finite animation or DOM change in the page, once 700 ms pass quiet
// plus the long tasks (count, total ms) and the mock API calls the switch made.
// --cpu 4 slows Chromium's main thread 4x (CDP CPU throttling), a rough stand-in for a phone's CPU.
// --browser webkit runs WebKit (the Mac app's WKWebView and the iPhone's Safari are WebKit); no trace there.
// --swiftshader uses the old headless shell with software drawing (a very weak GPU); the default is the real GPU.
// --trace writes a Chrome trace (DevTools Performance format) for the first-visit switches to Review and Money on
// the first device measured, at the first latency, into web/test-results/tab-trace-*.json (open them in chrome://tracing or DevTools).

import { chromium, webkit } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (!a.startsWith("--")) return acc;
    const next = all[i + 1];
    acc.push([a.slice(2), next && !next.startsWith("--") ? next : "1"]);
    return acc;
  }, []),
);
const URL_BASE = args.url ?? "http://localhost:5181";
const RUNS = Number(args.runs ?? 5);
const LATENCIES = String(args.latency ?? "30,300").split(",").map(Number);
const TRACE = args.trace === "1" && args.browser !== "webkit";
/** --trace-tabs Jobs,Home: which tabs a --trace run records (Review and Money by default). */
const TRACE_TABS = new Set((args["trace-tabs"] ?? "Review,Money").split(","));
const COLD = args.cold === "1";
const ONLY = args.device; // "desktop" | "phone"
const CPU = Number(args.cpu ?? 1);
const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "test-results");

const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true },
};
// Away from Home first, back to Home last, so every tab (Home too) gets a first and a return visit.
const ORDER = [
  { name: "Jobs", path: "/jobs" },
  { name: "Review", path: "/review" },
  { name: "Library", path: "/library" },
  { name: "Money", path: "/money" },
  { name: "Settings", path: "/settings" },
  { name: "Home", path: "/" },
];
const PHONE_MORE = new Set(["/jobs", "/settings"]);

/** Installed before the app: keeps the latency asked for, and collects long tasks, layout shifts and the tap time. */
function initScript(latencyMs) {
  let faults;
  Object.defineProperty(window, "__cfMockFaults", {
    configurable: true,
    get: () => faults,
    set: (v) => {
      faults = v;
      if (v && typeof v === "object") v.latencyMs = window.__measureLatency;
    },
  });
  window.__measureLatency = latencyMs;
  // The owner's app keeps a page loaded a moment ago without asking again (lib/hooks.ts FRESH_MS); browser automation
  // turns it off unless asked, since e2e tests change the mock behind the app's back.
  window.__cfFresh = true;
  const m = (window.__m = { longtasks: [], shifts: [], loafs: [], t0: 0 });
  try {
    // Long animation frames: a frame over 50 ms, with how much was script, style and layout, and which scripts.
    new PerformanceObserver((l) => {
      for (const e of l.getEntries())
        m.loafs.push({
          start: e.startTime,
          dur: e.duration,
          block: e.blockingDuration,
          render: e.renderStart ? e.startTime + e.duration - e.renderStart : 0,
          styleLayout: e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0,
          scripts: (e.scripts ?? []).map((x) => ({ dur: Math.round(x.duration), fn: x.sourceFunctionName, src: (x.sourceURL || "").split("/").pop(), inv: x.invoker, sl: Math.round(x.forcedStyleAndLayoutDuration) })),
        });
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch {
    // (this browser has no such entry type)
  }
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) m.longtasks.push({ start: e.startTime, dur: e.duration });
    }).observe({ type: "longtask", buffered: true });
  } catch {
    // (this browser has no such entry type)
  }
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) m.shifts.push({ start: e.startTime, value: e.value });
    }).observe({ type: "layout-shift", buffered: true });
  } catch {
    // (this browser has no such entry type)
  }
  addEventListener("pointerdown", (e) => (m.t0 = e.timeStamp), true);
  addEventListener("click", (e) => (m.click = e.timeStamp), true);
  const push = history.pushState.bind(history);
  history.pushState = (...a) => {
    m.nav = performance.now();
    return push(...a);
  };
}

/** Runs in the page: resolves with the switch's timings once the page has settled (or after 12 s). */
function watchSwitch({ path, linkSel }) {
  const m = window.__m;
  const main = document.querySelector("main.main");
  const oldPage = main?.lastElementChild; // the screen (CrSendNow's banner, when shown, comes before it)
  const ltBefore = m.longtasks.length;
  const shBefore = m.shifts.length;
  const lfBefore = m.loafs.length;
  const callsBefore = { ...(window.__cfMockCalls ?? {}) };
  let mutatedAt = 0;
  let mutatedWhat = "";
  let animAt = 0;
  const animNames = new Set();
  const mo = new MutationObserver((list) => {
    mutatedAt = performance.now();
    const t = list[list.length - 1].target;
    mutatedWhat = t.nodeType === 1 ? `${t.tagName.toLowerCase()}.${String(t.className).split(" ")[0]}` : t.parentElement ? `text in ${t.parentElement.tagName.toLowerCase()}.${String(t.parentElement.className).split(" ")[0]}` : "text";
  });
  if (main) mo.observe(main, { childList: true, subtree: true, attributes: true, characterData: true });
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
  };
  return new Promise((resolve) => {
    const out = { lit: null, page: null, content: null, settled: null };
    const began = performance.now();
    let prevFrame = began;
    let maxGap = 0;
    let slowFrames = 0;
    const tick = () => {
      const now = performance.now();
      const gap = now - prevFrame;
      prevFrame = now;
      if (out.settled === null && m.t0) {
        maxGap = Math.max(maxGap, gap);
        if (gap > 50) slowFrames++;
      }
      const t0 = m.t0 || began;
      if (out.lit === null && document.querySelector(linkSel)?.classList.contains("is-active")) out.lit = now - t0;
      if (out.page === null) {
        const pg = main?.lastElementChild;
        const pathOk = location.pathname === path;
        if (pathOk && pg && pg !== oldPage && oldPage?.isConnected !== true && !main.querySelector('[aria-busy="true"]')) out.page = now - t0;
      }
      if (out.page !== null && out.content === null) {
        const skel = [...main.querySelectorAll(".skeleton")].some(visible);
        if (!skel) out.content = now - t0;
      }
      // (the settle checks run at most every 50 ms: document.getAnimations() itself costs a few ms on a slow CPU)
      if (out.content !== null && now - (tick.last ?? 0) >= 50) {
        tick.last = now;
        const anims = document
          .getAnimations()
          .filter((a) => a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity));
        const lts = m.longtasks.slice(ltBefore);
        const shs = m.shifts.slice(shBefore);
        const lastLt = lts.length ? Math.max(...lts.map((l) => l.start + l.dur)) : 0;
        const lastSh = shs.length ? Math.max(...shs.map((s) => s.start)) : 0;
        if (anims.length) {
          animAt = now;
          for (const a of anims) animNames.add(a.animationName || a.transitionProperty || a.id || "web-animation");
        }
        const last = Math.max(t0 + out.content, lastLt, lastSh, mutatedAt, animAt);
        out.settledBy = last === animAt ? "animation" : last === mutatedAt ? `dom (${mutatedWhat})` : last === lastLt ? "long task" : last === lastSh ? "layout shift" : "content";
        if (now - last > 700 || now - t0 > 12000) {
          mo.disconnect();
          out.settled = last - t0;
          out.longtasks = lts.length;
          out.longtaskMs = Math.round(lts.reduce((s, l) => s + l.dur, 0));
          out.maxLongtask = Math.round(lts.reduce((s, l) => Math.max(s, l.dur), 0));
          const lfs = m.loafs.slice(lfBefore);
          out.loafs = lfs.length;
          out.loafMs = Math.round(lfs.reduce((s, l) => s + l.dur, 0));
          out.loafStyleLayoutMs = Math.round(lfs.reduce((s, l) => s + l.styleLayout, 0));
          out.loafDetail = lfs.map((l) => ({ at: Math.round(l.start - t0), dur: Math.round(l.dur), styleLayout: Math.round(l.styleLayout), render: Math.round(l.render), scripts: l.scripts.filter((x) => x.dur > 5) }));
          out.cls = +shs.reduce((s, x) => s + x.value, 0).toFixed(4);
          const calls = window.__cfMockCalls ?? {};
          out.calls = Object.keys(calls)
            .filter((k) => calls[k] !== (callsBefore[k] ?? 0))
            .map((k) => `${k}${calls[k] - (callsBefore[k] ?? 0) > 1 ? "x" + (calls[k] - (callsBefore[k] ?? 0)) : ""}`);
          out.timedOut = now - t0 > 12000;
          out.anims = [...animNames].join(",");
          out.click = m.click ? Math.round(m.click - t0) : null;
          out.nav = m.nav ? Math.round(m.nav - t0) : null;
          out.maxFrameGap = Math.round(maxGap);
          out.slowFrames = slowFrames;
          return resolve(out);
        }
      }
      if (now - began > 15000) {
        mo.disconnect();
        return resolve({ ...out, timedOut: true });
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function settleHome(page) {
  await page.waitForFunction(() => (document.querySelector("main.main")?.lastElementChild?.textContent ?? "").length > 40, null, { timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'), null, { timeout: 30000 });
  // Home's first draw, its covers and the idle prefetch (lib/firstScreen.ts: load + 1.2 s + idle, then each tab's code).
  await page.waitForTimeout(COLD ? 300 : 5000);
}

async function tapTab(page, device, path) {
  if (device === "desktop") {
    const sel = `.sidebar a.sidebar__item[href="${path}"]`;
    await page.locator(sel).click();
    return sel;
  }
  if (PHONE_MORE.has(path)) {
    await page.locator(".tabbar__more").tap();
    const sel = `.more-sheet__item[href="${path}"]`;
    await page.locator(sel).waitFor();
    await page.waitForTimeout(400); // the sheet's opening motion
    await page.locator(sel).tap();
    return `.tabbar__more`;
  }
  const sel = `.tabbar a.tabbar__item[href="${path}"]`;
  await page.locator(sel).tap();
  return sel;
}

async function oneSwitch(page, device, tab, traceName) {
  const linkSel =
    device === "desktop" ? `.sidebar a.sidebar__item[href="${tab.path}"]` : PHONE_MORE.has(tab.path) ? ".tabbar__more" : `.tabbar a.tabbar__item[href="${tab.path}"]`;
  // Moving the mouse onto the link first preloads its code (Nav's hover prefetch) like a real pointer would on a computer.
  if (device === "desktop") await page.locator(linkSel).hover();
  if (traceName) await page.context().browser().startTracing(page, { path: join(outDir, `tab-trace-${traceName}.json`), screenshots: true, categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame", "blink.user_timing", "v8.execute", "disabled-by-default-devtools.timeline.stack", "disabled-by-default-v8.cpu_profiler", "latencyInfo", "loading"] });
  const done = page.evaluate(watchSwitch, { path: tab.path, linkSel });
  await page.evaluate(() => Object.assign(window.__m, { t0: 0, click: 0, nav: 0 }));
  await tapTab(page, device, tab.path);
  const r = await done;
  if (traceName) await page.context().browser().stopTracing();
  return r;
}

const median = (xs) => {
  const v = xs.filter((x) => typeof x === "number").sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = v.length >> 1;
  return Math.round(v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2);
};

async function main() {
  mkdirSync(outDir, { recursive: true });
  // New headless Chromium draws on the real GPU (Metal on a Mac). The old headless shell (--swiftshader) draws in
  // software: every frame of the glass then takes about 300 ms, which is a weak-device worst case, not a Mac.
  const engine = args.browser === "webkit" ? webkit : chromium;
  const browser = await engine.launch(args.browser === "webkit" || args.swiftshader === "1" ? {} : { channel: "chromium" });
  const results = [];
  for (const [device, opts] of Object.entries(DEVICES)) {
    if (ONLY && ONLY !== device) continue;
    for (const latency of LATENCIES) {
      for (let run = 0; run < RUNS; run++) {
        const ctx = await browser.newContext({ ...opts, reducedMotion: "no-preference" });
        await ctx.addInitScript(initScript, latency);
        const page = await ctx.newPage();
        // --cpu 4: Chromium runs the page's main thread 4 times slower (a rough mid-range phone); WebKit cannot.
        if (CPU > 1 && args.browser !== "webkit") await (await ctx.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: CPU });
        await page.goto(URL_BASE + "/", { waitUntil: "load" });
        await settleHome(page);
        for (const round of [1, 2]) {
          for (const tab of ORDER) {
            const trace =
              TRACE && run === 0 && round === 1 && device === (ONLY ?? "desktop") && latency === LATENCIES[0] && TRACE_TABS.has(tab.name)
                ? `${device}${CPU > 1 ? `-cpu${CPU}` : ""}-${tab.name.toLowerCase()}-first-${latency}ms`
                : null;
            const r = await oneSwitch(page, device, tab, trace);
            results.push({ device, latency, run, visit: round === 1 ? "first" : "return", tab: tab.name, ...r });
            process.stderr.write(`${device} ${latency}ms run${run} ${round === 1 ? "first " : "return"} ${tab.name.padEnd(8)} lit ${fmt(r.lit)} page ${fmt(r.page)} content ${fmt(r.content)} settled ${fmt(r.settled)} click ${fmt(r.click)} nav ${fmt(r.nav)} gap ${fmt(r.maxFrameGap)} slow ${r.slowFrames} lt ${r.longtasks}/${r.longtaskMs}ms loaf ${r.loafs}/${r.loafMs}ms(style+layout ${r.loafStyleLayoutMs}) settledBy ${r.settledBy} anims ${r.anims} calls ${r.calls?.join(",")}\n`);
            await page.waitForTimeout(250);
          }
        }
        await ctx.close();
      }
    }
  }
  await browser.close();

  const rows = [];
  for (const device of Object.keys(DEVICES))
    for (const latency of LATENCIES)
      for (const visit of ["first", "return"])
        for (const tab of ORDER) {
          const s = results.filter((r) => r.device === device && r.latency === latency && r.visit === visit && r.tab === tab.name);
          if (!s.length) continue;
          rows.push({
            device,
            latency,
            visit,
            tab: tab.name,
            n: s.length,
            lit: median(s.map((r) => r.lit)),
            page: median(s.map((r) => r.page)),
            content: median(s.map((r) => r.content)),
            settled: median(s.map((r) => r.settled)),
            nav: median(s.map((r) => r.nav)),
            maxFrameGap: median(s.map((r) => r.maxFrameGap)),
            slowFrames: median(s.map((r) => r.slowFrames)),
            longtaskMs: median(s.map((r) => r.longtaskMs)),
            loafMs: median(s.map((r) => r.loafMs)),
            loafStyleLayoutMs: median(s.map((r) => r.loafStyleLayoutMs)),
            maxLongtask: median(s.map((r) => r.maxLongtask)),
            calls: s[0].calls?.join(",") ?? "",
          });
        }
  console.log("\nMedians (ms from the pointerdown on the tab)\n");
  console.table(rows);
  if (args.json) writeFileSync(args.json, JSON.stringify({ rows, results }, null, 2));
}

const fmt = (x) => (typeof x === "number" ? String(Math.round(x)).padStart(5) : "  n/a");

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

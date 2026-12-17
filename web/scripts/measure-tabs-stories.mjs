// Measures how long switching between Clips Funded's tabs takes (the owner, Dec 2026: "When switching between tabs,
// it's too slow"). Measuring only: it changes nothing in the app.
//
//   node scripts/measure-tabs-stories.mjs [--base http://localhost:5182] [--device desktop|iphone] [--engine chromium|webkit]
//        [--runs 5] [--cpu 1] [--gpu 1] [--trace "Characters>Vehicles,Review>Library"] [--out <dir>] [--json <file>]
//
// Each run is a fresh browser context: open the app, tap the workspace switch to Clips Funded, wait for it, then tap
// every tab once (first visit) and every tab again (return visit). Per tap, timed in the page from the pointerdown:
//   hl     the tapped tab's highlight is on (is-active)
//   drawn  <main data-st-page> names the tapped page (the shell draws the new page)
//   ready  drawn, no "Getting it ready" (.st-loading / .st-stg-loading) left in the page, painted (next frame)
//   anim   the running build-in / transition animations on the page have all ended (what the eye waits for)
//   loaf   long animation frames (Chromium only) between the tap and ready: count, total and blocking ms, top scripts
// --trace records a Chrome trace and a CPU profile of the named switches (from > to) in a fresh session, after the
// first-visit warm-up of "from", and prints where the time went.
import { chromium, webkit } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const BASE = arg("base", "http://localhost:5182");
const DEVICE = arg("device", "desktop");
const ENGINE = arg("engine", "chromium");
const RUNS = Number(arg("runs", "5"));
const CPU = Number(arg("cpu", "1"));
const TRACE = arg("trace", "");
const OUT = arg("out", "/tmp");
const JSON_OUT = arg("json", "");
const PHONE = DEVICE === "iphone";
// The Mac's real GPU (Metal) in headless Chromium; without it Chromium draws every glass frame in software
// (SwiftShader), which makes the glass look far costlier than on the owner's machine. --gpu 0 for software.
const GPU = arg("gpu", "1") !== "0";
const LAUNCH = ENGINE === "chromium" && GPU ? { args: ["--enable-gpu", "--use-angle=metal", "--ignore-gpu-blocklist"] } : {};

const VIEW = PHONE
  ? { viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: ENGINE !== "firefox", hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" }
  : { viewport: { width: 1440, height: 900 } };

/** The tabs, in tapping order: [name, selector of the tab to tap]. On a phone: the four tabs and Chat's round button. */
const TABS = PHONE
  ? [
      ["Home", '.st-tabbar__item[aria-label^="Home"]'],
      ["Ideas", '.st-tabbar__item[aria-label^="Ideas"]'],
      ["Make", '.st-tabbar__item[aria-label^="Make"]'],
      ["Review", '.st-tabbar__item[aria-label^="Review"]'],
      ["Chat", ".st-circle"],
    ]
  : ["Dashboard", "Ideas", "Characters", "Vehicles", "Production", "Series", "Review", "Library", "Chat", "References", "Social accounts", "Settings"].map((n) => [
      n,
      `.st-rail .st-rail__item:has(.st-rail__label)`, // narrowed by label below
    ]);

const engine = ENGINE === "webkit" ? webkit : chromium;
const median = (xs) => {
  const v = xs.filter((x) => typeof x === "number" && isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const r0 = (x) => (x == null ? "-" : Math.round(x));

/** In the page: timestamps the first pointerdown after arm(), and records long animation frames. */
const INSTALL = () => {
  if (window.__cfm) return;
  // (as the owner's app: a page loaded a moment ago is not asked for again, lib/hooks.ts FRESH_MS)
  window.__cfFresh = true;
  const m = (window.__cfm = { t0: null, loaf: [], lt: [] });
  addEventListener("pointerdown", () => m.t0 === null && (m.t0 = performance.now()), true);
  try {
    new PerformanceObserver((l) => m.loaf.push(...l.getEntries().map((e) => ({ s: e.startTime, d: e.duration, b: e.blockingDuration, r: e.renderStart, st: e.styleAndLayoutStart, scripts: e.scripts.map((x) => ({ d: x.duration, f: x.forcedStyleAndLayoutDuration, src: (x.sourceURL || "").replace(location.origin, ""), fn: x.sourceFunctionName, inv: x.invoker })) })))).observe({ type: "long-animation-frame", buffered: false });
  } catch {
    /* not in this browser */
  }
  try {
    new PerformanceObserver((l) => m.lt.push(...l.getEntries().map((e) => ({ s: e.startTime, d: e.duration })))).observe({ type: "longtask" });
  } catch {
    /* not in this browser */
  }
};

/** In the page: waits after the tap for hl, drawn, ready and anim; returns their times from the pointerdown. */
const WAIT = ([tabSel, label, want]) =>
  new Promise((resolve) => {
    const m = window.__cfm;
    m.t0 = null;
    const tab = () => (label ? [...document.querySelectorAll(tabSel)].find((a) => a.querySelector(".st-rail__label")?.textContent.trim() === label) : document.querySelector(tabSel));
    const out = { hl: null, drawn: null, ready: null, anim: null, animCount: 0, loadingSeen: false };
    const start = performance.now();
    const loop = () => {
      const now = performance.now();
      if (m.t0 === null) {
        if (now - start > 15000) return resolve({ error: "no tap" });
        return requestAnimationFrame(loop);
      }
      const t = now - m.t0;
      const main = document.querySelector("main[data-st-page]");
      if (out.hl === null && tab()?.classList.contains("is-active")) out.hl = t;
      if (out.drawn === null && main?.dataset.stPage === want) out.drawn = t;
      const loading = main?.querySelector(".st-loading, .st-stg-loading");
      if (loading) out.loadingSeen = true;
      if (out.drawn !== null && out.ready === null && !loading) out.ready = t;
      if (out.ready !== null && out.anim === null) {
        const running = document.getAnimations().filter((a) => a.playState === "running" && isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity) && !(a.effect?.getComputedTiming?.().iterations === Infinity));
        out.animCount = Math.max(out.animCount, running.length);
        if (!out.animList) {
          const names = {};
          for (const a of running) {
            const k = `${a.animationName || a.transitionProperty || a.id || "waapi"}@${Math.round(a.effect.getComputedTiming().endTime)}ms`;
            names[k] = (names[k] || 0) + 1;
          }
          out.animList = Object.entries(names).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, v]) => `${v}x ${k}`);
        }
        if (!running.length) out.anim = t;
      }
      if (out.anim !== null || t > 15000) {
        const end = m.t0 + (out.ready ?? t);
        const loaf = m.loaf.filter((e) => e.s + e.d > m.t0 && e.s < end);
        const scripts = {};
        for (const e of loaf) for (const s of e.scripts) {
          const k = `${s.inv} ${s.src.split("?")[0]}${s.fn ? ":" + s.fn : ""}`;
          scripts[k] = (scripts[k] || 0) + s.d;
        }
        const top = Object.entries(scripts).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${Math.round(v)}ms ${k}`);
        // Rendering (style, layout, paint and the compositor handoff after the scripts), per frame: from renderStart.
        const styleLayout = loaf.reduce((a, e) => a + (e.r ? e.s + e.d - e.r : 0), 0);
        const scriptMs = loaf.reduce((a, e) => a + e.scripts.reduce((b, x) => b + x.d, 0), 0);
        resolve({ ...out, anims: out.animList, scriptMs, loafN: loaf.length, loafMs: loaf.reduce((a, e) => a + e.d, 0), blockMs: loaf.reduce((a, e) => a + e.b, 0), styleLayoutMs: styleLayout, top, ltN: m.lt.filter((e) => e.s > m.t0 && e.s < end).length });
        return;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });

async function settle(page) {
  await page.waitForTimeout(400);
  await page.evaluate(() => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 2000 }) : setTimeout(r, 300))));
  await page.waitForTimeout(200);
}

async function openSession(browser) {
  const ctx = await browser.newContext({ ...VIEW, reducedMotion: "no-preference" });
  const page = await ctx.newPage();
  let cdp = null;
  if (ENGINE === "chromium") {
    cdp = await ctx.newCDPSession(page);
    if (CPU > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
  }
  const chunks = [];
  page.on("request", (r) => {
    if (r.resourceType() === "script" || r.url().endsWith(".js")) chunks.push({ at: Date.now(), url: r.url().replace(BASE, "") });
  });
  await page.addInitScript(INSTALL);
  const t = Date.now();
  await page.goto(BASE + "/");
  const sw = page.locator('.ws-switch__opt[data-ws-type="stories"]:visible, a[aria-label="Go to Clips Funded"]:visible').first();
  await sw.waitFor({ timeout: 30000 });
  await settle(page);
  const loadMs = Date.now() - t;
  // The workspace switch itself: from the tap to the Clips Funded dashboard drawn.
  const tSw = Date.now();
  const swWait = page.evaluate(WAIT, [".st-rail__item.is-active", null, "/stories"]);
  await sw.click();
  const swRes = await swWait;
  const switchMs = Date.now() - tSw;
  await page.waitForFunction(() => document.querySelector("main[data-st-page]")?.dataset.stPage?.startsWith("/stories"), null, { timeout: 15000 });
  if (page.url().includes("/stories/setup")) console.log("  (setup opened by itself)");
  await settle(page);
  const glass = await page.evaluate(() => ({ glass: document.querySelector(".stories-app")?.dataset.glass, lens: document.documentElement.dataset.lens, liquid: document.querySelectorAll(".is-liquid").length }));
  return { ctx, page, cdp, chunks, loadMs, switchMs, swRes, glass };
}

/** Taps one tab and times it. */
async function tapTab(page, chunks, [name, sel]) {
  const label = PHONE ? null : name;
  const loc = PHONE ? page.locator(sel).first() : page.locator(".st-rail .st-rail__item").filter({ has: page.locator(".st-rail__label", { hasText: new RegExp(`^${name}$`) }) }).first();
  const want = await loc.getAttribute("href");
  const n0 = chunks.length;
  const wait = page.evaluate(WAIT, [PHONE ? sel : ".st-rail .st-rail__item", label, want]);
  await loc.click();
  const res = await wait;
  res.chunks = chunks.slice(n0).map((c) => c.url.split("?")[0]);
  res.url = page.url().replace(BASE, "");
  return res;
}

async function measure() {
  const browser = await engine.launch(LAUNCH);
  const rows = {}; // name -> { first: [], back: [] }
  const meta = [];
  for (let run = 0; run < RUNS; run++) {
    const s = await openSession(browser);
    meta.push({ loadMs: s.loadMs, switchMs: s.switchMs, switchReady: s.swRes.ready, switchAnim: s.swRes.anim, ...s.glass });
    console.log(`run ${run + 1}: app ${s.loadMs} ms, switch to Clips Funded ready ${r0(s.swRes.ready)} ms (anim ${r0(s.swRes.anim)}), glass ${s.glass.glass}/${s.glass.lens} liquid=${s.glass.liquid}`);
    // The first tab (Dashboard / Home) is where the switch lands: start from the second, end back at the first.
    const order = [...TABS.slice(1), TABS[0]];
    for (const pass of ["first", "back"]) {
      for (const tab of order) {
        const res = await tapTab(s.page, s.chunks, tab);
        (rows[tab[0]] ??= { first: [], back: [] })[pass].push(res);
        await settle(s.page);
      }
    }
    await s.ctx.close();
  }
  await browser.close();
  return { rows, meta };
}

function report({ rows, meta }) {
  console.log(`\n== Clips Funded tab switches: ${DEVICE} ${VIEW.viewport.width}x${VIEW.viewport.height}, ${ENGINE}${ENGINE === "chromium" ? (GPU ? " gpu" : " software") : ""}, cpu x${CPU}, medians of ${RUNS} (ms from the tap) ==`);
  console.log(`app open ${r0(median(meta.map((m) => m.loadMs)))}, switch to Clips Funded ready ${r0(median(meta.map((m) => m.switchReady)))} / settled ${r0(median(meta.map((m) => m.switchAnim)))}`);
  const head = "tab".padEnd(16) + "| visit | hl   drawn ready anim | loaf# loafMs script render | loading? | animations waited for (run 1)";
  console.log(head);
  const summary = [];
  for (const [name, v] of Object.entries(rows)) {
    for (const pass of ["first", "back"]) {
      const xs = v[pass];
      const md = (k) => median(xs.map((x) => x[k]));
      const row = { tab: name, visit: pass, hl: md("hl"), drawn: md("drawn"), ready: md("ready"), anim: md("anim"), loafN: md("loafN"), loafMs: md("loafMs"), scriptMs: md("scriptMs"), blockMs: md("blockMs"), styleLayoutMs: md("styleLayoutMs"), loading: xs.filter((x) => x.loadingSeen).length, chunks: [...new Set(xs.flatMap((x) => x.chunks || []))].slice(0, 5), top: xs[0]?.top ?? [], anims: xs[0]?.anims ?? [], all: xs.map((x) => Math.round(x.ready)) };
      summary.push(row);
      console.log(`${name.padEnd(16)}| ${pass.padEnd(5)} | ${String(r0(row.hl)).padStart(4)} ${String(r0(row.drawn)).padStart(5)} ${String(r0(row.ready)).padStart(5)} ${String(r0(row.anim)).padStart(5)} | ${String(r0(row.loafN)).padStart(4)} ${String(r0(row.loafMs)).padStart(6)} ${String(r0(row.scriptMs)).padStart(6)} ${String(r0(row.styleLayoutMs)).padStart(6)} | ${row.loading}/${xs.length}      | ${row.anims.slice(0, 3).join(", ")}${row.chunks.length ? " | chunks: " + row.chunks.join(",") : ""}`);
    }
  }
  const all = (pass, k) => median(summary.filter((s) => s.visit === pass).map((s) => s[k]));
  console.log(`ALL tabs median: first ready ${r0(all("first", "ready"))} anim ${r0(all("first", "anim"))}; return ready ${r0(all("back", "ready"))} anim ${r0(all("back", "anim"))}`);
  return summary;
}

/** Records a trace and a CPU profile of one switch (from > to) in a fresh session, and prints where the time went. */
async function trace(pair) {
  const [from, to] = pair.split(">").map((x) => x.trim());
  const browser = await chromium.launch(LAUNCH);
  const s = await openSession(browser);
  const byName = Object.fromEntries(TABS.map((t) => [t[0], t]));
  if (from !== TABS[0][0]) {
    await tapTab(s.page, s.chunks, byName[from]);
    await settle(s.page);
  }
  mkdirSync(OUT, { recursive: true });
  const base = join(OUT, `trace-stories-${DEVICE}-${from}-to-${to}`.replace(/\s+/g, "_"));
  await s.cdp.send("Profiler.enable");
  await s.cdp.send("Profiler.setSamplingInterval", { interval: 100 });
  await browser.startTracing(s.page, { path: base + ".json", categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame", "blink.user_timing", "v8.execute", "loading", "cc", "gpu", "viz"] });
  await s.cdp.send("Profiler.start");
  const res = await tapTab(s.page, s.chunks, byName[to]);
  await s.page.waitForTimeout(100);
  const { profile } = await s.cdp.send("Profiler.stop");
  await browser.stopTracing();
  writeFileSync(base + ".cpuprofile", JSON.stringify(profile));
  await s.ctx.close();
  await browser.close();

  console.log(`\n== trace ${DEVICE} ${from} > ${to}: hl ${r0(res.hl)} drawn ${r0(res.drawn)} ready ${r0(res.ready)} anim ${r0(res.anim)} (${base}.json / .cpuprofile) ==`);
  // CPU profile: self time by function (and by file), the window from the first sample to the last.
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const files = new Map();
  const dt = profile.timeDeltas;
  for (let i = 0; i < profile.samples.length; i++) {
    const n = nodes.get(profile.samples[i]);
    const cf = n.callFrame;
    const file = (cf.url || "").replace(BASE, "").split("?")[0] || `(${cf.functionName || "native"})`;
    const k = `${cf.functionName || "(anon)"} ${file}:${cf.lineNumber + 1}`;
    const d = (dt[i + 1] ?? 0) / 1000;
    self.set(k, (self.get(k) || 0) + d);
    files.set(file, (files.get(file) || 0) + d);
  }
  const top = (m, n) => [...m.entries()].filter(([k]) => !/^\(idle\)|\(program\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, n);
  console.log("CPU self time by file:");
  for (const [k, v] of top(files, 12)) console.log(`  ${v.toFixed(1).padStart(7)} ms  ${k}`);
  console.log("CPU self time by function:");
  for (const [k, v] of top(self, 18)) console.log(`  ${v.toFixed(1).padStart(7)} ms  ${k}`);
  // Inclusive time by app function (components and hooks under src/), to name what React was rendering.
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const incl = new Map();
  for (let i = 0; i < profile.samples.length; i++) {
    const d = (dt[i + 1] ?? 0) / 1000;
    const seen = new Set();
    for (let id = profile.samples[i]; id; id = parent.get(id)) {
      const cf = nodes.get(id).callFrame;
      if (!cf.url.includes("/src/") || !cf.functionName) continue;
      const k = `${cf.functionName} ${cf.url.replace(BASE, "").split("?")[0]}`;
      if (seen.has(k)) continue;
      seen.add(k);
      incl.set(k, (incl.get(k) || 0) + d);
    }
  }
  console.log("Inclusive time, app functions (src/):");
  for (const [k, v] of [...incl.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${v.toFixed(1).padStart(7)} ms  ${k}`);
  // The trace: main-thread time by event name, and the frames.
  const { readFileSync } = await import("node:fs");
  const ev = JSON.parse(readFileSync(base + ".json", "utf8")).traceEvents;
  const thread = ev.find((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain" && ev.some((x) => x.pid === e.pid && x.name === "FunctionCall"));
  const mains = ev.filter((e) => thread && e.pid === thread.pid && e.tid === thread.tid && e.ph === "X");
  const byEv = new Map();
  for (const e of mains) byEv.set(e.name, (byEv.get(e.name) || 0) + (e.dur || 0) / 1000);
  console.log("Main thread (trace) by event:");
  for (const [k, v] of [...byEv.entries()].sort((a, b) => b[1] - a[1]).slice(0, 16)) console.log(`  ${v.toFixed(1).padStart(7)} ms  ${k}`);
  const tasks = mains.filter((e) => e.name === "RunTask" && e.dur > 50000).map((e) => Math.round(e.dur / 1000));
  console.log(`Long tasks (>50ms): ${tasks.length ? tasks.join(", ") : "none"} ms`);
  const gpuEv = new Map();
  for (const e of ev.filter((x) => x.ph === "X" && (x.cat || "").match(/gpu|viz|cc/) && !(thread && x.pid === thread.pid && x.tid === thread.tid))) gpuEv.set(e.name, (gpuEv.get(e.name) || 0) + (e.dur || 0) / 1000);
  console.log("Other threads (gpu/viz/cc) top:");
  for (const [k, v] of [...gpuEv.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`  ${v.toFixed(1).padStart(7)} ms  ${k}`);
}

const result = await measure();
const summary = report(result);
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ device: DEVICE, engine: ENGINE, cpu: CPU, runs: RUNS, meta: result.meta, summary }, null, 1));
if (TRACE && ENGINE === "chromium") for (const pair of TRACE.split(",")) await trace(pair);

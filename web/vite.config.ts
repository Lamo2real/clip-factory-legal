import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const root = import.meta.dirname;

/**
 * Names the chunk of a module the entry reaches by static imports alone ("app"): the app's first download. Screens,
 * Ask's panel and Clips Funded, reached only through import(), keep their own chunks (src/app/screens.tsx, §73).
 */
function startupChunk(id: string, ctx: { getModuleInfo(id: string): { isEntry: boolean; importers: readonly string[] } | null }): string | null {
  const seen = new Map<string, boolean>();
  const reach = (at: string): boolean => {
    const known = seen.get(at);
    if (known !== undefined) return known;
    seen.set(at, false);
    const info = ctx.getModuleInfo(at);
    const yes = !!info && (info.isEntry || info.importers.some(reach));
    seen.set(at, yes);
    return yes;
  };
  const info = ctx.getModuleInfo(id);
  return info && !info.isEntry && reach(id) ? "app" : null;
}

/** Lists public/ files worth precaching (icons, manifest), as site-absolute URLs. */
function publicFiles(dir = join(root, "public")): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    // Clips Funded's sound samples (public/sounds/, 4 MB, docs/CONTRACTS.md §45.41) load only when one is played.
    if (dir === join(root, "public") && name === "sounds") continue;
    if (statSync(full).isDirectory()) out.push(...publicFiles(full));
    // The big 1024px icon is only downloaded during the posting setup (§17.2): not worth precaching.
    else if (name !== "config.json" && name !== "clip-factory-1024.png") out.push("/" + relative(join(root, "public"), full).split("\\").join("/"));
  }
  return out;
}

/** Reads the current commit from .git without running git (works in CI checkouts and plain clones). */
function gitShortSha(): string | null {
  try {
    const gitDir = join(root, "..", ".git");
    if (!existsSync(join(gitDir, "HEAD"))) return null;
    const head = readFileSync(join(gitDir, "HEAD"), "utf8").trim();
    if (/^[0-9a-f]{40}$/.test(head)) return head.slice(0, 7);
    const ref = /^ref: (.+)$/.exec(head)?.[1];
    if (!ref) return null;
    const loose = join(gitDir, ref);
    if (existsSync(loose)) return readFileSync(loose, "utf8").trim().slice(0, 7);
    const packed = existsSync(join(gitDir, "packed-refs")) ? readFileSync(join(gitDir, "packed-refs"), "utf8") : "";
    const line = packed.split("\n").find((l) => l.endsWith(` ${ref}`));
    return line ? line.slice(0, 7) : null;
  } catch {
    return null;
  }
}

/**
 * The version this build reports (import.meta.env.VITE_APP_VERSION) and compares with /version.json:
 * VITE_APP_VERSION from the environment, else the git short sha, else "dev" (which never asks to update).
 */
export function appVersion(): string {
  const fromEnv = process.env.VITE_APP_VERSION?.trim();
  if (fromEnv) return fromEnv;
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  return gitShortSha() ?? "dev";
}

/**
 * Emits version.json with this build's version. The deploy overwrites it with the release areas
 * (scripts/release-areas.sh); this copy keeps local previews and first deploys consistent.
 */
function versionFile(version: string): Plugin {
  return {
    name: "cf-version-file",
    apply: "build",
    generateBundle() {
      const body = { version, builtAt: new Date().toISOString(), areas: [] as string[] };
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify(body) + "\n" });
    },
  };
}

/**
 * Emits sw.js from sw/sw.js with the build's version and the exact list of hashed assets, so a new
 * deploy installs a new worker that precaches the new shell and drops the old cache.
 */
function serviceWorker(appVer: string): Plugin {
  return {
    name: "cf-service-worker",
    apply: "build",
    generateBundle(_options, bundle) {
      const version = `${appVer}-${Date.now().toString(36)}`;
      // Fonts outside the Latin subset load (and get cached) only if a page ever needs them.
      const assets = Object.keys(bundle)
        .filter((f) => !/\.(woff2?|ttf)$/.test(f) || (/-latin-(?!ext)/.test(f) && f.endsWith(".woff2")))
        .map((f) => "/" + f);
      const precache = Array.from(new Set(["/", "/index.html", ...assets.filter((a) => a !== "/version.json"), ...publicFiles()]));
      const source = readFileSync(join(root, "sw/sw.js"), "utf8")
        .replace("__CF_VERSION__", JSON.stringify(version))
        .replace("__CF_PRECACHE__", JSON.stringify(precache));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

/**
 * Ask Clip Factory's corpus for the API (docs/CONTRACTS.md §19.2): emits assets/help-corpus.<sha256-12>.json
 * (immutable, cached) and names it in index.html (uploaded no-cache) with a cf-help-corpus meta tag, so the API
 * always reads the corpus of the UI that is deployed. The app itself imports the corpus lazily.
 */
export function helpCorpusFile(source: Buffer | string): string {
  return `assets/help-corpus.${createHash("sha256").update(source).digest("hex").slice(0, 12)}.json`;
}

function helpCorpus(): Plugin {
  let fileName = "";
  return {
    name: "cf-help-corpus",
    apply: "build",
    buildStart() {
      const source = readFileSync(join(root, "src/features/help/help-corpus.json"));
      fileName = helpCorpusFile(source);
      this.emitFile({ type: "asset", fileName, source });
    },
    transformIndexHtml() {
      return [{ tag: "meta", attrs: { name: "cf-help-corpus", content: `/${fileName}` }, injectTo: "head" }];
    },
  };
}

/**
 * The screen of the address the app opens at starts downloading with the app itself (§73), not after it: emits
 * assets/open.<sha>.js, a tiny script (the site allows no inline script) that adds a modulepreload for that screen's
 * chunk and the chunks it imports, and names it in index.html ahead of the app.
 */
const OPEN_AT: [string, string][] = [
  ["^/jobs$", "src/screens/jobs/Jobs.tsx"],
  ["^/jobs/[^/]+$", "src/screens/jobs/JobDetail.tsx"],
  ["^/review$", "src/screens/review/Review.tsx"],
  ["^/library$", "src/screens/library/Library.tsx"],
  ["^/money$", "src/screens/money/MoneyDashboard.tsx"],
  ["^/clips/[^/]+$", "src/screens/clip/ClipPerformance.tsx"],
  ["^/campaigns$", "src/screens/campaigns/CampaignsPage.tsx"],
  ["^/campaigns/find$", "src/screens/campaigns/FindPage.tsx"],
  ["^/campaigns/[^/]+$", "src/screens/campaigns/CampaignPage.tsx"],
  ["^/settings(/|$)", "src/screens/settings/Settings.tsx"],
];

function screenOpen(): Plugin {
  let fileName = "";
  return {
    name: "cf-screen-open",
    apply: "build",
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).filter((c) => c.type === "chunk");
      type Chunk = (typeof chunks)[number];
      const byName = new Map(chunks.map((c) => [c.fileName, c]));
      const closure = (chunk: Chunk, out: Set<string>, skip: ReadonlySet<string>): Set<string> => {
        if (out.has(chunk.fileName) || skip.has(chunk.fileName)) return out;
        out.add(chunk.fileName);
        for (const dep of chunk.imports) {
          const next = byName.get(dep);
          if (next) closure(next, out, skip);
        }
        return out;
      };
      // What index.html already loads: the entry and everything it imports.
      const startup = new Set<string>();
      for (const entry of chunks.filter((c) => c.isEntry)) closure(entry, startup, new Set());
      const unix = (id: string) => id.split("\\").join("/");
      const map = OPEN_AT.flatMap(([at, module]) => {
        // A screen may share its chunk with code other screens use (then it is not that chunk's facade).
        const chunk = chunks.find((c) => (c.moduleIds ?? Object.keys(c.modules)).some((id) => unix(id).endsWith("/" + module)));
        return chunk ? [[at, [...closure(chunk, new Set(), startup)]] as const] : [];
      });
      if (map.length === 0) return;
      // Needed before any screen's first call, on every address: the sign-in library (the mock API in mock builds).
      const always = new Set<string>();
      for (const c of chunks)
        if ((c.moduleIds ?? Object.keys(c.modules)).some((id) => /[/\\]aws-amplify[/\\]|[/\\]src[/\\]api[/\\]mock[/\\]index\.ts$/.test(id)))
          closure(c, always, startup);
      const source =
        `(function(){var p=location.pathname.replace(/\\/+$/,"")||"/";var m=${JSON.stringify(map)};var a=${JSON.stringify([...always])};` +
        `for(var i=0;i<m.length;i++)if(new RegExp(m[i][0]).test(p)){a=a.concat(m[i][1]);break}` +
        `a.forEach(function(f){var l=document.createElement("link");l.rel="modulepreload";l.href="/"+f;l.crossOrigin="";document.head.appendChild(l)})})();\n`;
      fileName = `assets/open.${createHash("sha256").update(source).digest("hex").slice(0, 12)}.js`;
      this.emitFile({ type: "asset", fileName, source });
    },
    transformIndexHtml: {
      order: "post",
      handler() {
        return fileName ? [{ tag: "script", attrs: { src: `/${fileName}`, async: true }, injectTo: "head-prepend" }] : [];
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  // `vite --mode mock` is the same as VITE_MOCK=1: the whole UI runs on the in-memory API.
  if (mode === "mock") process.env.VITE_MOCK ??= "1";
  const version = appVersion();
  return {
    plugins: [react(), helpCorpus(), versionFile(version), screenOpen(), serviceWorker(version)],
    define: { "import.meta.env.VITE_APP_VERSION": JSON.stringify(version) },
    // The app imports config/monetization.json from the repo root (docs/CONTRACTS.md §25.2): let the dev server read it.
    // stories/config: Lamo Stories' own config (docs/CONTRACTS.md §45.34), read by its screens in dev mode only.
    server: { port: 5173, fs: { allow: [root, join(root, "..", "config"), join(root, "..", "stories", "config")] } },
    build: {
      outDir: "dist",
      sourcemap: false,
      target: "es2022",
      // Everything the first screen needs is one chunk (§73): left alone, the bundler split the code the entry shares
      // with the lazy screens into about 20 small chunks, each one more request before the app could start.
      rolldownOptions: { output: { codeSplitting: { groups: [{ name: startupChunk }] } } },
    },
  };
});

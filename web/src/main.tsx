import "@fontsource-variable/inter/index.css";
import "@fontsource/tinos/400.css";
// The one mono face for figures, steps, counts, tags and tiny captions only (CONTRACTS §100.1, ADR-165; OFL).
import "@fontsource-variable/jetbrains-mono/wght.css";
import "@fontsource/tinos/400-italic.css";
import "./styles/fonts.css";
import "./styles/tokens.css";
// Clips Funded keeps the dark tokens inside its own pane (the light look re-points :root, light.css).
import "./styles/tokens-stories.css";
// Lengths (the dimensional token codes of docs/design/drawings): both apps, Clips Funded overrides on .stories-app.
import "./styles/dimensions.css";
import "./styles/base.css";
import "./styles/glass.css";
import "./styles/components.css";
import "./styles/fly.css";
import "./styles/motion.css";
// Draw, lift and fade: the shared entry motion of both apps (draw-in lines, lifting layers, sheet order).
import "./styles/draw.css";
// Pixel moments and the shared press, leave, pop and tip classes (§79): right after draw.css, whose lift it extends.
import "./styles/pixel.css";
// The reel look's shared parts (§100.2): step dots, the slate, count stats, tiles, tags, stamps, bars and grids.
import "./styles/reel.css";
import "./styles/layout.css";
import "./styles/screens.css";
import "./styles/system.css";
import "./styles/settings.css";
import "./styles/performance.css";
import "./styles/engagement.css";
import "./styles/setup.css";
import "./styles/self-serve.css";
import "./styles/help.css";
import "./styles/money-dash.css";
import "./styles/ask.css";
import "./styles/setup-todo.css";
import "./styles/glide.css";
import "./styles/roll.css";
import "./styles/drop.css";
import "./styles/cr-overlay.css";
// The motion kit both apps share (lib/press.tsx): the tap's light, the busy ring and done tick, the send-off.
import "./styles/press.css";
// The light look (CONTRACTS §115): last, so it wins over every sheet above by order.
import "./styles/light.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { watchTabPresses } from "./lib/tabTiming.ts";

watchTabPresses();
import { ErrorBoundary } from "./app/ErrorBoundary.tsx";
import { installClickSounds } from "./lib/sound.ts";
import { installPress } from "./lib/press.tsx";
import { sounds } from "./lib/sounds.ts";
import { initPwa } from "./lib/pwa.ts";
import { startUpdateChecks } from "./lib/update.ts";
import { applyLookNow } from "./lib/look.ts";
import { installInputModality } from "./lib/inputModality.ts";
import { installStatusBar } from "./app/statusBar.ts";
import { installDropGuard } from "./lib/dropGuard.ts";

// Refraction inside backdrop-filter only works in Chromium; elsewhere the lens bends a copy of the backdrop on the GPU (lib/mirrorGlass.ts, §63).
const brands = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData?.brands;
if (brands?.some((b) => b.brand === "Chromium")) document.documentElement.classList.add("refract");

// See-through in the desktop app: the page goes transparent before anything is drawn (§22.3).
applyLookNow();

installInputModality();
// The phone's status bar: how tall it is, so each app draws its own backdrop under the clock, over the page, from its
// very first frame (app/statusBar.ts).
installStatusBar();
// A file or a link dropped where no drop zone took it never replaces the app or opens a page (§12.5, §45.40).
installDropGuard();
installClickSounds(sounds);
installPress();
initPwa();
startUpdateChecks();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary scope="app">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// The studio's players (the character samples, the engine revs) share one AudioContext and one turn: a new sound stops
// whichever player sounds now, so two never play over each other, and every one stops when the app leaves the screen.
// Each player keeps its own decoding and its own "what plays" state; it registers how it stops here.

let ctx: AudioContext | null = null;
const players = new Set<() => void>();
let watching = false;

/** Called inside the tap: making or resuming the context there is what lets iOS play it. Null without Web Audio. */
export function studioAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx ??= new Ctor();
    // Not only "suspended": WebKit also has "interrupted" (a call, Siri, another app's audio).
    if (ctx.state !== "running" && ctx.state !== "closed") {
      const resumed: Promise<void> | undefined = ctx.resume();
      resumed?.catch(() => undefined);
    }
    return ctx;
  } catch {
    return null;
  }
}

/** A player's stop: called before any player starts a sound, and when the page is hidden. */
export function addPlayer(stop: () => void): void {
  players.add(stop);
  if (watching || typeof document === "undefined") return;
  watching = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") stopAllPlayers();
  });
}

/** Stops whatever any player sounds now (a player starting its own sound calls this first). */
export function stopAllPlayers(): void {
  for (const stop of players) stop();
}

/** For tests: a fresh context on the next tap. */
export function resetAudioForTests(): void {
  ctx = null;
}

// Split screen (owner request, 2026-12-13): the clip plays on top and the owner's own game video (Subway Surfers,
// Minecraft parkour or another game) plays below. Off unless ticked; once ticked, a game and the game video are both
// needed before Make clips. Pure helpers, so the rules are unit-tested (test/splitScreen.test.ts).
import type { SplitGame, SplitScreen } from "../api/types.ts";

export const GAMES: readonly { value: SplitGame; label: string }[] = [
  { value: "subway_surfers", label: "Subway Surfers" },
  { value: "minecraft_parkour", label: "Minecraft parkour" },
  { value: "other", label: "Other" },
];

/** The longest name for an Other game (the API's limit too). */
export const GAME_NAME_MAX = 40;

export interface SplitState {
  on: boolean;
  game: SplitGame | null;
  gameName: string;
  /** The game video once it is all up. */
  video: { key: string; filename: string } | null;
  /** The game video is going up now. */
  uploading: boolean;
}

export const SPLIT_OFF: SplitState = { on: false, game: null, gameName: "", video: null, uploading: false };

function nameOk(name: string): boolean {
  const n = name.trim();
  return n.length >= 1 && n.length <= GAME_NAME_MAX;
}

/** The one short line saying what split screen still needs, or null when nothing is missing (or it is off). */
export function splitMissing(s: SplitState): string | null {
  if (!s.on) return null;
  if (!s.game) return "Pick a game.";
  if (s.game === "other" && !nameOk(s.gameName)) return "Type the game's name.";
  if (s.uploading) return "Wait for your game video.";
  if (!s.video) return "Add your game video.";
  return null;
}

/** True when split screen lets Make clips go: off, or ticked with a game and its video all up. */
export function splitReady(s: SplitState): boolean {
  return splitMissing(s) === null;
}

/** What POST /v1/jobs gets: absent when split screen is off or not ready. */
export function splitPayload(s: SplitState): SplitScreen | undefined {
  if (!s.on || !splitReady(s) || !s.game || !s.video) return undefined;
  return {
    game: s.game,
    ...(s.game === "other" ? { gameName: s.gameName.trim() } : {}),
    key: s.video.key,
    filename: s.video.filename,
  };
}

/** The game's name on screen: its label, or the owner's own name for Other. */
export function gameLabel(s: Pick<SplitScreen, "game" | "gameName">): string {
  if (s.game === "other") return s.gameName?.trim() || "Other";
  return GAMES.find((g) => g.value === s.game)?.label ?? "Other";
}

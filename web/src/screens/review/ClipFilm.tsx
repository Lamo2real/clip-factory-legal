// How a clip works: a 3.6 s film of one Review card drawing itself (MOTION-SPEC §8, dimensional-drawing-motion). The
// card's outline draws, then the 9:16 video inside it, then its name and its one main button; each fill fades in after
// its line; then three one-word labels come in one after another on short leader lines: Video, Name, Post. It holds.
// It lives at the top of the card's one folded section (Checks before posting), plays once the first time that fold
// opens on this device, and after that shows its last frame; Replay plays it again. No sound. Under calm motion it
// shows the last frame and no Replay. Closing the fold stops it at once (the fold hides it; its end state stays).
//
// Interruptible and pure: the parts are CSS transitions from draw.css (stroke-dashoffset, opacity, fill-opacity), so a
// Replay starts from wherever each line is; no requestAnimationFrame loop.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Icon } from "../../components/Icon.tsx";
import { calmNow, DRAW_TOKENS, watchDrawDone } from "../../lib/drawIn.tsx";

const KEY = "cf.review.clipFilmSeen";
const STEP = DRAW_TOKENS["--stagger-draw"];

function readSeen(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
let seen = readSeen();
const listeners = new Set<() => void>();
function markSeen() {
  seen = true;
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // No storage (a private window): it plays once per visit instead.
  }
  for (const l of listeners) l();
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** A line that starts drawing at `at` ms and draws for `dur` ms (draw.css reads --i × --stagger-draw as its start). */
const line = (at: number, dur: number): CSSProperties => ({ ["--i" as string]: at / STEP, ["--draw-dur" as string]: `${dur}ms` });
/** A shape or word that only fades in, at `at` ms. */
const fade = (at: number): CSSProperties => ({ ["--draw-last" as string]: `${at}ms`, ["--draw-dur" as string]: "0ms" });

/** The film's timeline in ms (MOTION-SPEC §8): one thing leads at a time. */
export const FILM = {
  card: [0, 900],
  video: [600, 900],
  play: 1300,
  name: [1200, 700],
  nameShort: [1350, 650],
  post: [1500, 700],
  labels: [2200, 2500, 2800],
  lead: 250,
  word: 150,
  end: 3600,
} as const;

export function ClipFilm() {
  const isSeen = useSyncExternalStore(subscribe, () => seen, () => true);
  // How many times it was told to play on this card (the first open of the fold on this device, or a Replay).
  const [run, setRun] = useState(0);
  // Whether its fold is open: Replay is there only then, so a closed fold adds no control to the card (the normal
  // way's controls stay exactly as they were, two-ways.spec.ts).
  const [open, setOpen] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const calm = calmNow();
  // Not seen yet: it waits hidden inside the closed fold, so the first frame the owner sees is the empty start.
  const armed = !calm && (run > 0 || !isSeen);

  // The first time the fold opens on this device, it plays.
  useEffect(() => {
    const fold = svg.current?.closest("details");
    if (!fold) return;
    setOpen(fold.open);
    const onToggle = () => {
      setOpen(fold.open);
      if (!fold.open || seen || calmNow()) return;
      markSeen();
      setRun((r) => r + 1);
    };
    fold.addEventListener("toggle", onToggle);
    return () => fold.removeEventListener("toggle", onToggle);
  }, []);

  // Each play: hidden at once (no motion out), the browser takes that in, then every part draws from there.
  useLayoutEffect(() => {
    const el = svg.current;
    if (!run || !el || calmNow()) return;
    el.setAttribute("data-draw", "hold");
    const first = el.querySelector("[data-draw-kind]");
    if (first) void getComputedStyle(first).opacity;
    el.setAttribute("data-draw", "on");
  }, [run]);

  // Once it has landed, the dash is dropped (data-draw "done"), so the card, the video and the Post outline join where
  // their paths start, the same as the seen frame.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    return watchDrawDone(el);
  }, []);

  const L = (at: number, dur: number) => ({ pathLength: 1, "data-draw-kind": "line", style: line(at, dur) });
  const F = (at: number) => ({ "data-draw-kind": "fade", style: fade(at) });
  const [v, n, p] = FILM.labels;
  return (
    <div className="clip-film">
      <div className="clip-film__head">
        <p className="field__label clip-film__title">How a clip works</p>
        {calm || !open ? null : (
          <button type="button" className="icon-btn clip-film__replay" aria-label="Replay how a clip works" onClick={() => setRun((r) => r + 1)}>
            <Icon name="retry" size={20} />
          </button>
        )}
      </div>
      <svg
        ref={svg}
        className={armed ? "clip-film__svg draw-in" : "clip-film__svg"}
        data-draw={armed ? "hold" : undefined}
        viewBox="0 0 300 170"
        role="img"
        aria-label="A clip card: the video, its name, and the Post button."
      >
        <rect className="clip-film__card" x={10} y={10} width={196} height={150} rx={22} {...L(...FILM.card)} />
        <rect className="clip-film__video" x={22} y={23} width={70} height={124} rx={12} {...L(...FILM.video)} />
        <path className="clip-film__play" d="M50 75 66 85 50 95Z" {...F(FILM.play)} />
        <line className="clip-film__name" x1={108} y1={44} x2={190} y2={44} {...L(...FILM.name)} />
        <line className="clip-film__name clip-film__name--short" x1={108} y1={60} x2={166} y2={60} {...L(...FILM.nameShort)} />
        <rect className="clip-film__post" x={106} y={118} width={86} height={28} rx={14} {...L(...FILM.post)} />
        <line className="clip-film__lead" x1={98} y1={92} x2={226} y2={92} {...L(v, FILM.lead)} />
        <text className="clip-film__label" x={232} y={96} {...F(v + FILM.word)}>
          Video
        </text>
        <line className="clip-film__lead" x1={196} y1={52} x2={226} y2={52} {...L(n, FILM.lead)} />
        <text className="clip-film__label" x={232} y={56} {...F(n + FILM.word)}>
          Name
        </text>
        <line className="clip-film__lead" x1={198} y1={132} x2={226} y2={132} {...L(p, FILM.lead)} />
        <text className="clip-film__label" x={232} y={136} {...F(p + FILM.word)}>
          Post
        </text>
      </svg>
    </div>
  );
}

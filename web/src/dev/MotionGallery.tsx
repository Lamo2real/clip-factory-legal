// Mock (e2e) mode only, at /__motion: one Button per action motion kind, so motion.spec.ts can tap each one and
// check the order (the handler fires before the motion ends), the reduced fade, the failure and the overflow rules
// (docs/CONTRACTS.md §20.10). The router only answers this address when the mock build is running.
// Under them, the entry motion of draw.css side by side (MOTION-SPEC): a tick drawing in, a ring drawing its arc, an
// eased progress bar and a list lifting in order; "Play again" mounts them afresh. Last, the pixel moments and the
// shared classes of §79, one sample each (lib/pixel.ts, lib/celebrate.ts, styles/pixel.css).
import { useRef, useState, type MouseEvent } from "react";
import { PageHeader, Progress, Segmented, Stepper, Toggle, Button } from "../components/ui.tsx";
import { DrawIcon } from "../components/Icon.tsx";
import { DoneTick } from "../components/DoneTick.tsx";
import { ProgressRing } from "../components/ProgressRing.tsx";
import { Roll } from "../components/Roll.tsx";
import { celebrate } from "../lib/celebrate.ts";
import { staggerStyle } from "../lib/drawIn.tsx";
import { useLeave, type LeaveKind } from "../lib/leave.ts";
import { useListRise } from "../lib/listRise.ts";
import { ACT_KINDS } from "../lib/motion.ts";
import { cropMarks, pixelBurst, pixelDissolve, pixelReturn, type MarkMode } from "../lib/pixel.ts";

/** The draw.css samples; a new `key` mounts them again, so they play from the start. */
function DrawSamples() {
  return (
    <div className="motion-gallery__draw">
      <DrawIcon name="checkCircle" size={56} />
      <ProgressRing value={0.6} size={64} label="Sample ring: 60 percent">
        60%
      </ProgressRing>
      <Progress value={0.6} label="Sample bar: 60 percent" />
      <ul className="motion-gallery__lift lift-stagger">
        {["One", "Two", "Three"].map((word, i) => (
          <li key={word} className="glass" style={staggerStyle(i)}>
            {word}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Restarts a one-shot class on an element (taken off and put back on the next frame). */
function replay(el: Element | null, cls: string, ms: number) {
  if (!el) return;
  el.classList.remove(cls);
  requestAnimationFrame(() => {
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), ms);
  });
}

const LEAVE_KINDS: LeaveKind[] = ["yes", "no", "quiet"];

/** The pixel moments and the shared classes of §79. */
function PixelSamples() {
  const [ticks, setTicks] = useState(0);
  const [count, setCount] = useState(812);
  const [words, setWords] = useState(0);
  const [done, setDone] = useState(false);
  const [cards, setCards] = useState(["A", "B", "C", "D"]);
  const [gone, setGone] = useState(false);
  const leave = useLeave<string>();
  const list = useRef<HTMLUListElement>(null);
  const dissolveRef = useRef<HTMLDivElement>(null);
  const badge = useRef<HTMLSpanElement>(null);
  const refused = useRef<HTMLButtonElement>(null);
  const sweep = useRef<HTMLDivElement>(null);
  useListRise(list, cards.join(","));
  const marks = (mode: MarkMode) => (e: MouseEvent<HTMLButtonElement>) => void cropMarks(e.currentTarget, mode);
  return (
    <div className="motion-gallery__pixel">
      <div className="motion-gallery__grid">
        <Button variant="primary" onClick={(e) => celebrate(e.currentTarget, { size: "medium", tap: true })}>
          Celebrate
        </Button>
        <Button onClick={(e) => pixelBurst({ x: e.clientX, y: e.clientY }, 60)}>Pixel burst</Button>
        <Button onClick={marks("arrive")}>Marks arrive</Button>
        <Button onClick={marks("fire")}>Marks fire</Button>
        <Button onClick={marks("fold")}>Marks fold</Button>
      </div>
      <div className="motion-gallery__grid">
        <div ref={dissolveRef} className="glass motion-gallery__card" hidden={gone}>
          A clip card
        </div>
        <Button
          onClick={() => {
            if (gone) {
              setGone(false);
              requestAnimationFrame(() => pixelReturn(dissolveRef.current));
            } else void pixelDissolve(dissolveRef.current).then(() => setGone(true));
          }}
        >
          {gone ? "Bring back" : "Throw away"}
        </Button>
      </div>
      <div className="motion-gallery__grid">
        <DoneTick key={ticks} size={40} />
        <Button onClick={() => setTicks((n) => n + 1)}>Tick again</Button>
        <span ref={badge} className="badge-pop motion-gallery__badge">
          3
        </span>
        <Button onClick={() => replay(badge.current, "is-popping", 240)}>Badge pop</Button>
        <span className="motion-gallery__num">
          <Roll n={count} text={String(count)} pop />
        </span>
        <Button onClick={() => setCount((n) => n + 37)}>Roll pop</Button>
      </div>
      <div className="motion-gallery__grid">
        <button ref={refused} type="button" className="btn btn--glass btn--md" onClick={() => replay(refused.current, "is-refused", 340)}>
          Refuse
        </button>
        <button type="button" className="btn btn--glass btn--md" data-tip="A tip" aria-label="A tip">
          Tip
        </button>
        <span className="motion-gallery__words">
          <span key={words} className="swap-text">
            {words % 2 ? "Your settings are on" : "Use my settings"}
          </span>
        </span>
        <Button onClick={() => setWords((n) => n + 1)}>Swap words</Button>
      </div>
      <div className="motion-gallery__grid">
        <div ref={sweep} className="glass motion-gallery__card">
          Kept now
        </div>
        <Button onClick={() => replay(sweep.current, "done-sweep", 960)}>Done sweep</Button>
        <div className={`progress progress--primary motion-gallery__bar${done ? " is-done" : ""}`} role="progressbar" aria-label="Sample done bar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={done ? 100 : 60}>
          <span className="progress__fill" style={{ transform: `translateX(${done ? 0 : -40}%)`, ["--p" as string]: done ? 1 : 0.6 }} />
        </div>
        <Button onClick={() => setDone((d) => !d)}>{done ? "Not done" : "Bar done"}</Button>
      </div>
      <ul ref={list} className="motion-gallery__lift">
        {cards.map((c) => (
          <li key={c} data-rise={c} className={`glass tap${leave.leavingClass(c)}`}>
            {c}
          </li>
        ))}
      </ul>
      <div className="motion-gallery__grid">
        {LEAVE_KINDS.map((kind) => (
          <Button key={kind} onClick={() => cards[0] && leave.leave(cards[0], kind, () => setCards((cs) => cs.slice(1)))}>
            {`Leave ${kind}`}
          </Button>
        ))}
        <Button onClick={() => setCards(["A", "B", "C", "D"])}>Reset list</Button>
      </div>
    </div>
  );
}

export function MotionGallery() {
  const [failing, setFailing] = useState(false);
  const [count, setCount] = useState(3);
  const [pick, setPick] = useState<"a" | "b">("a");
  const [starred, setStarred] = useState(false);
  const [take, setTake] = useState(0);
  const fire = (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.dataset.fired = String(performance.now());
    return failing ? Promise.reject(new Error("pretend failure")) : undefined;
  };
  return (
    <div className="page motion-gallery">
      <PageHeader title="Motion gallery" lede="Every action motion, one button each. Test page: mock mode only." />
      <section className="panel glass motion-gallery__panel">
        <Toggle checked={failing} onChange={setFailing} label="Make them fail" description="Each button's action fails, so it shakes instead." />
        <div className="motion-gallery__grid" data-gallery="actions">
          {ACT_KINDS.map((kind) =>
            kind === "star" ? (
              <Button
                key={kind}
                act={kind}
                data-kind={kind}
                aria-pressed={starred}
                onClick={(e) => {
                  setStarred((s) => !s);
                  return fire(e);
                }}
              >
                {kind}
              </Button>
            ) : (
              <Button key={kind} act={kind} data-kind={kind} variant={kind === "send" ? "primary" : "glass"} onClick={fire}>
                {kind}
              </Button>
            ),
          )}
        </div>
        <Stepper value={count} min={1} max={9} onChange={setCount} label="Things" />
        <Segmented
          value={pick}
          onChange={setPick}
          label="Pick one"
          options={[
            { value: "a", label: "First" },
            { value: "b", label: "Second" },
          ]}
        />
      </section>
      <section className="panel glass motion-gallery__panel" aria-label="Draw and lift">
        <DrawSamples key={take} />
        <Button variant="glass" icon="retry" onClick={() => setTake((n) => n + 1)}>
          Play again
        </Button>
      </section>
      <section className="panel glass motion-gallery__panel" aria-label="Pixel moments">
        <PixelSamples />
      </section>
    </div>
  );
}

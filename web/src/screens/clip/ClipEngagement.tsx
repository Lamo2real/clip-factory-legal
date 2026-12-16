// Clip page › Engagement: the engagement rate the way pros count it, and "How long people watch" from start to end,
// for all apps together (weighted by views) or one app at a time. The maths is lib/engagement.ts.
import { useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { ClipPerformance } from "../../api/types.ts";
import { Icon } from "../../components/Icon.tsx";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { Roll } from "../../components/Roll.tsx";
import { Segmented } from "../../components/ui.tsx";
import { PLATFORM_LABEL } from "../../lib/format.ts";
import { compact, full } from "../../lib/metrics.ts";
import { engagedPlatforms, engagement, formatRate, mss, nearestPoint, statusWord, watchView, type EngFilter, type EngParts, type WatchView } from "../../lib/engagement.ts";
import { calmNow, DRAW_TOKENS, useDrawIn } from "../../lib/drawIn.tsx";
import { prefersReducedMotion, usePrefs } from "../../lib/prefs.ts";

export function ClipEngagement({ perf }: { perf: ClipPerformance }) {
  const platforms = engagedPlatforms(perf);
  const [picked, setPicked] = useState<EngFilter>("all");
  const prefs = usePrefs();
  const [motion] = useState(() => !prefersReducedMotion());
  const id = useId();
  if (!platforms.length) return null;
  // A tab whose app went away falls back to All.
  const filter: EngFilter = picked === "all" || platforms.includes(picked) ? picked : "all";
  const eng = engagement(perf, filter);
  const watch = watchView(perf, filter);
  const animate = motion && !prefs.reduceMotion;
  const options = [{ value: "all" as EngFilter, label: "All" }, ...platforms.map((p) => ({ value: p as EngFilter, label: PLATFORM_LABEL[p] }))];

  return (
    <section className="perf-eng glass" aria-labelledby={`${id}-t`} data-help="clip-engagement">
      <h2 className="perf-eng__title" id={`${id}-t`}>
        Engagement
      </h2>
      {platforms.length > 1 ? (
        <div className="perf-eng__bar">
          <Segmented value={filter} options={options} onChange={setPicked} label="Show which app" />
        </div>
      ) : null}

      <Score rate={eng.rate} parts={eng.parts} />

      <h3 className="perf-eng__sub">How long people watch</h3>
      <Graph key={filter} watch={watch} durationSec={perf.clip.durationSec} animate={animate} />
    </section>
  );
}

function Score({ rate, parts }: { rate: number | null; parts: EngParts }) {
  const word = rate === null ? null : statusWord(rate);
  const rows: { label: string; value: number }[] = [
    { label: "Likes", value: parts.likes },
    { label: "Comments", value: parts.comments },
    { label: "Shares", value: parts.shares },
    { label: "Saves", value: parts.saves },
    ...(parts.commentsAndShares ? [{ label: "Comments and shares", value: parts.commentsAndShares }] : []),
    { label: "Views", value: parts.views },
  ];
  return (
    <div className="perf-eng__score">
      <p className="perf-eng__rate">
        <span className="perf-eng__num" aria-hidden="true" data-eng="rate">
          {/* A new rate (another app picked, fresh numbers) rolls to its value (§79); the first is just shown. */}
          <Roll n={rate} text={formatRate(rate)} />
        </span>
        {word ? (
          <span className="perf-eng__word" aria-hidden="true" data-word={word}>
            {word}
          </span>
        ) : null}
        <span className="sr-only">{rate === null ? "Engagement: no views yet" : `Engagement ${rate.toFixed(1)} percent: ${word}`}</span>
      </p>
      {rate === null ? <p className="perf-eng__line">No views yet</p> : null}
      <details className="cr-fold perf-eng__fold">
        <summary className="cr-fold__q">
          <Icon name="info" size={18} />
          <span>What counts</span>
          <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
        </summary>
        <div className="cr-fold__body">
          <ul className="perf-eng__parts">
            {rows.map((r) => (
              <li key={r.label} className="perf-eng__part">
                <span>{r.label}</span>
                <span className="perf-eng__part-num" aria-hidden="true">
                  <Roll n={r.value} text={compact(r.value)} />
                </span>
                <span className="sr-only">{full(r.value)}</span>
              </li>
            ))}
          </ul>
          <p className="perf-eng__fine">Likes + comments + shares + saves, divided by views. The way pros count it.</p>
          <p className="perf-eng__fine">Each app counts views its own way.</p>
        </div>
      </details>
    </div>
  );
}

function Graph({ watch, durationSec, animate }: { watch: WatchView; durationSec: number; animate: boolean }) {
  if (watch.empty) {
    return watch.note ? (
      <p className="perf-eng__line">{watch.note}</p>
    ) : (
      <p className="perf-eng__empty">
        <Icon name="clock" size={20} />
        Watch data comes in a day or two.
      </p>
    );
  }
  // Its own component, so its hooks first run when the plot is really there: watch data that arrives later (the
  // 60 s poll or a live event updates perf in place) still gets measured and drawn.
  return <WatchPlot watch={watch} durationSec={durationSec} animate={animate} />;
}

function WatchPlot({ watch, durationSec, animate }: { watch: WatchView; durationSec: number; animate: boolean }) {
  // The line draws itself in (a graph line: --dur-draw-long), its area fades in after 60 % of it, then the marks.
  // Entry motion runs once, as the plot arrives, never on scroll (MOTION-SPEC): it draws only if it is on screen
  // when it mounts; below the fold it is simply there, already drawn.
  const svg = useRef<SVGSVGElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [draw, setDraw] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    if (draw !== null) return;
    const el = box.current;
    if (!animate || !el || calmNow()) return setDraw(false);
    const r = el.getBoundingClientRect();
    setDraw(r.top < window.innerHeight && r.bottom > 0);
  }, [animate, draw]);
  // Drawn in the plot's own pixels (not a stretched 100-wide box), so the line keeps its 2.5 px stroke without
  // non-scaling-stroke, which would break the draw's pathLength dash. Measured before the first paint.
  const size = useBoxSize(svg);
  const calm = useCallback(() => draw !== true || calmNow(), [draw]);
  useDrawIn(svg, { duration: DRAW_TOKENS["--dur-draw-long"], calm });
  const H = watch.yMax;
  const y = (v: number) => H - Math.max(0, Math.min(H, v));
  // Until measured (never painted: the size lands before the first paint), the 100 x H box.
  const W = size?.w ?? 100;
  const PH = size?.h ?? H;
  const sx = (v: number) => ((v / 100) * W).toFixed(2);
  const sy = (v: number) => ((y(v) / H) * PH).toFixed(2);
  const line = watch.curve.map(([px, py], i) => `${i ? "L" : "M"}${sx(px)} ${sy(py)}`).join(" ");
  const area = watch.curve.length ? `${line} L${sx(watch.curve.at(-1)![0])} ${PH} L${sx(watch.curve[0]![0])} ${PH} Z` : "";
  const top = (v: number) => `${(y(v) / H) * 100}%`;
  const drop = watch.drop;
  const markers = watch.markers;
  // The crosshair (a pointer, a tap or the arrow keys): one point of the curve, its time and how many still watch.
  const [at, setAt] = useState<number | null>(null);
  const pts = watch.curve;
  const hit = at !== null ? pts[at] : undefined;
  const tip = hit ? `${mss((hit[0] / 100) * durationSec)} · ${Math.round(hit[1])}% still watching` : "";
  function pick(clientX: number) {
    const el = box.current?.querySelector<HTMLElement>(".perf-eng__plot");
    if (!el || !pts.length) return;
    const r = el.getBoundingClientRect();
    setAt(nearestPoint(pts, ((clientX - r.left) / Math.max(1, r.width)) * 100));
  }
  return (
    <>
      <div ref={box} className={`perf-eng__graph${draw ? " is-draw" : ""}`}>
        <div className="perf-eng__yaxis" aria-hidden="true">
          <span>{H}%</span>
          <span>{Math.round(H / 2)}%</span>
          <span>0%</span>
        </div>
        <div
          className="perf-eng__plot"
          tabIndex={pts.length ? 0 : undefined}
          role="group"
          aria-label="How long people watch. Use the left and right arrow keys to read each point."
          onPointerMove={(e) => pick(e.clientX)}
          onPointerDown={(e) => pick(e.clientX)}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setAt(null);
          }}
          onBlur={() => setAt(null)}
          onKeyDown={(e) => {
            if (!pts.length) return;
            const last = pts.length - 1;
            const now = at ?? 0;
            const next =
              e.key === "ArrowLeft" ? Math.max(0, now - (at === null ? 0 : 1)) : e.key === "ArrowRight" ? Math.min(last, now + (at === null ? 0 : 1)) : e.key === "Home" ? 0 : e.key === "End" ? last : null;
            if (next === null) return;
            e.preventDefault();
            setAt(next);
          }}
        >
          <svg ref={svg} className="perf-eng__svg" viewBox={`0 0 ${W} ${PH}`} preserveAspectRatio="none" role="img" aria-label={watch.summary || "How long people watch"}>
            {area ? <path className="perf-eng__area" d={area} /> : null}
            {line ? <path className="perf-eng__line-path" d={line} vectorEffect={size ? undefined : "non-scaling-stroke"} /> : null}
          </svg>
          {markers.map((mk, i) =>
            mk.kind === "line" ? (
              <span key={i} className="perf-eng__vline" style={{ left: inside(mk.x, 2) }} aria-hidden="true" />
            ) : (
              <span key={i} className="perf-eng__dot" style={{ left: inside(mk.x, 5), top: top(mk.y) }} aria-hidden="true" />
            ),
          )}
          {drop ? (
            <>
              <span className="perf-eng__dot is-drop" style={{ left: inside(drop.x, 7), top: top(drop.y) }} aria-hidden="true" />
              <span className={`perf-eng__drop${drop.x > 60 ? " is-left" : ""}${drop.y > H * 0.7 ? " is-below" : ""}`} style={{ left: inside(drop.x, 12), top: top(drop.y) }} aria-hidden="true">
                Most leave here · {mss(drop.sec)}
              </span>
            </>
          ) : null}
          {hit ? (
            <>
              <span className="perf-eng__cross" style={{ left: inside(hit[0], 1) }} aria-hidden="true" />
              <span className="perf-eng__dot is-cross" style={{ left: inside(hit[0], 5), top: top(hit[1]) }} aria-hidden="true" />
              <span className="perf-eng__tip" data-align={hit[0] < 30 ? "start" : hit[0] > 70 ? "end" : "mid"} style={{ left: inside(hit[0], 1) }} aria-hidden="true">
                {tip}
              </span>
            </>
          ) : null}
        </div>
        <div className="perf-eng__xaxis" aria-hidden="true">
          <span>0:00</span>
          <span>{mss(durationSec)}</span>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {tip}
      </p>
      {markers.length ? (
        <ul className="perf-eng__keys" aria-label="What each app shares">
          {markers.map((mk, i) => (
            <li key={i} className={`perf-eng__key is-${mk.kind}`}>
              <span className="perf-eng__key-mark" aria-hidden="true">
                <PlatformMark platform={mk.platform} size={14} />
              </span>
              <span aria-hidden="true">{mk.label}</span>
              <span className="sr-only">{mk.spoken}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {watch.curve.length ? (
        <ul className="sr-only" aria-label="Key points">
          <li>{watch.summary}</li>
          {[0, 25, 50, 75, 100].map((q) => {
            const p = watch.curve.find(([x]) => x === q);
            return p ? <li key={q}>{`At ${mss((q / 100) * durationSec)}: ${Math.round(p[1])}% still watching`}</li> : null;
          })}
        </ul>
      ) : null}
      {watch.note ? <p className="perf-eng__line">{watch.note}</p> : null}
    </>
  );
}

/** The element's size in CSS pixels, kept up to date (rounded to 0.5 px so a sub-pixel wobble re-renders nothing). */
function useBoxSize(ref: RefObject<Element | null>): { w: number; h: number } | null {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width * 2) / 2;
      const h = Math.round(r.height * 2) / 2;
      if (w > 0 && h > 0) setSize((o) => (o && o.w === w && o.h === h ? o : { w, h }));
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** A left position at x % of the plot, kept `px` from each edge so a dot or label never sticks out of it. */
function inside(x: number, px: number): string {
  return `clamp(${px}px, ${x}%, calc(100% - ${px}px))`;
}

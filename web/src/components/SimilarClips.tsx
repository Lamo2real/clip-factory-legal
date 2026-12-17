import { useEffect, useId, useRef, useState } from "react";
import { api } from "../api/index.ts";
import { Cover } from "./Cover.tsx";
import type { SimilarClip } from "../api/types.ts";
import { count, MOMENT_LABEL } from "../lib/format.ts";
import { Icon } from "./Icon.tsx";
import { DRAW_TOKENS } from "../lib/drawIn.tsx";
import { A } from "./ui.tsx";
import { keepLoaded, loadMark, peekLoaded } from "../lib/hooks.ts";

/** "86% alike" from a 0..1 similarity. */
export function alike(similarity: number): string {
  return `${Math.round(Math.min(1, Math.max(0, similarity)) * 100)}% alike`;
}

/**
 * "Like clips that did well": the owner's posted clips most like this one, with how they did (docs/CONTRACTS.md
 * §14.6). Advice, not a rule. Loads once the card is near the screen, and shows nothing at all when there is nothing
 * to show (no measured clips yet, or the search failed).
 */
export function SimilarClips({ clipId }: { clipId: string }) {
  // (what it showed last shows again at once, and is not asked for again while fresh, §107)
  const [clips, setClips] = useState<SimilarClip[] | null>(() => peekLoaded<SimilarClip[]>("similar", clipId).value);
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  const anchor = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (near || !anchor.current) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: "400px 0px" },
    );
    // The anchor itself has no box (nothing shows until there is something to show): watch the nearest box holding
    // it. A parent drawn as its children alone (display: contents, Review's body on a phone, §94 D1) has none either.
    let holder: HTMLElement = anchor.current.parentElement ?? anchor.current;
    while (holder.parentElement && getComputedStyle(holder).display === "contents") holder = holder.parentElement;
    io.observe(holder);
    return () => io.disconnect();
  }, [near]);

  useEffect(() => {
    if (!near) return;
    const seen = peekLoaded<SimilarClip[]>("similar", clipId);
    if (seen.fresh) {
      setClips(seen.value);
      return;
    }
    let gone = false;
    const mark = loadMark();
    api()
      .similarClips(clipId)
      .then((found) => {
        const top = found.slice(0, 5);
        keepLoaded("similar", clipId, top, mark);
        if (!gone) setClips(peekLoaded<SimilarClip[]>("similar", clipId).value ?? top);
      })
      .catch(() => !gone && setClips((was) => was ?? []));
    return () => {
      gone = true;
    };
  }, [near, clipId]);

  if (!clips?.length) return <div ref={anchor} className="similar-anchor" aria-hidden="true" />;

  return (
    <section className="similar" aria-labelledby={`${id}-t`}>
      <h3 className="similar__title" id={`${id}-t`}>
        <Icon name="trend" size={16} />
        <span>Like clips that did well</span>
      </h3>
      {/* Each tile opens that clip's page (it looks like a clip card, so a tap must do what a card does). The tiles
          are links, so the keyboard reaches each one and scrolls the strip to it: the list itself takes no focus. */}
      <ul className="similar__list" aria-labelledby={`${id}-t`}>
        {clips.map((c, i) => (
          // The tile (the link) carries the card look; its list item keeps the tile's width in the scrolling strip. The
          // tiles fade in in reading order when they arrive (a fade only: a lift would scroll the strip's own box).
          <li key={c.clipId} className="fade-in" style={{ flex: "none", ["--fade-delay" as string]: `${Math.min(i * DRAW_TOKENS["--stagger"], DRAW_TOKENS["--stagger-max"])}ms` }}>
            <A href={`/clips/${c.clipId}`} className="similar__item" style={{ textDecoration: "none" }}>
              <span className="similar__cover"><Cover clipId={c.clipId} src={c.coverUrl} /></span>
              <span className="similar__text">
                <span className="similar__hook clamp-2 user-text">{c.hook}</span>
                <span className="similar__meta">
                  {c.performance ? (
                    <span className="similar__views">
                      <Icon name="eye" size={14} />
                      {count(c.performance.views)} views
                    </span>
                  ) : (
                    <span>{MOMENT_LABEL[c.momentType]}</span>
                  )}
                  <span>{alike(c.similarity)}</span>
                </span>
              </span>
            </A>
          </li>
        ))}
      </ul>
    </section>
  );
}

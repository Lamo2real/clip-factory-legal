// Home › A hit! (docs/CONTRACTS.md §77 Make more like a hit): a clip that went viral on any platform, and the one more
// like it that Clip Factory makes for Review. Up to 3 hits: the cover, the views on that platform, one word of status,
// one short line and at most one small button. Nothing here posts: the clip waits in Review for Upload (or the
// owner's own auto-posting). A failed load or no hits hides the tile. The first sight of a hit plays the celebration.
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { api } from "../../api/index.ts";
import { friendlyMessage } from "../../api/errors.ts";
import type { ViralHit, ViralList } from "../../api/types.ts";
import { useSessionIfAny } from "../../app/session.tsx";
import { Cover } from "../../components/Cover.tsx";
import { Icon } from "../../components/Icon.tsx";
import { PlatformMark } from "../../components/PlatformMark.tsx";
import { Roll } from "../../components/Roll.tsx";
import { useToast } from "../../components/Toasts.tsx";
import { Button, LinkButton, Pill } from "../../components/ui.tsx";
import { burst, centerOf } from "../../lib/confetti.ts";
import { count, PLATFORM_LABEL } from "../../lib/format.ts";
import { useLoad } from "../../lib/hooks.ts";
import { useLiveEvents } from "../../lib/live.ts";
import { prefersReducedMotion } from "../../lib/prefs.ts";
import { hasTapped } from "../../lib/sound.ts";
import { sounds } from "../../lib/sounds.ts";
import { autoPostsHits, markHit, seenHit, tileWords, whyWords } from "../../lib/viral.ts";
import { lift, useArrival } from "../../lib/arrival.ts";
import { loadViral } from "../loaders.ts";
import { PressLabel, sendOff, sendTarget, usePressState } from "../../lib/press.tsx";

/** The most hits the tile shows (the API sends 3 at most too). */
export const HITS_MAX = 3;

export function HitsTile() {
  const loaded = useLoad<ViralList>(loadViral, "", "viral");
  const { reload } = loaded;
  const hits = loaded.error ? [] : (loaded.data?.hits ?? []).slice(0, HITS_MAX);
  const autoOn = useSessionIfAny()?.me?.settings.autoPost?.on === true;
  const arriving = useArrival(hits.length > 0);
  const tile = useRef<HTMLElement>(null);
  // A follow-up job starting or ending, or its clip landing in Review or going up: the tile asks again (never on each
  // step of a running job).
  const jobIds = new Set(hits.map((h) => h.followUp?.jobId).filter(Boolean));
  const clipIds = new Set(hits.map((h) => h.followUp?.clipId).filter(Boolean));
  useLiveEvents(
    (e) => {
      if (e.type === "job" && (e.item ? !!e.item.followUpOf && e.item.status !== "running" : jobIds.has(e.id))) void reload();
      else if (e.type === "clip" && (e.item ? !!e.item.followUpOf || clipIds.has(e.id) : clipIds.has(e.id))) void reload();
    },
    () => void reload(),
  );
  // The first sight of a hit on this device: confetti and the success sound, once (motion off: the sound only).
  const fresh = hits.filter((h) => !seenHit(h.clipId)).map((h) => h.clipId).join(",");
  useEffect(() => {
    if (!fresh) return;
    for (const id of fresh.split(",")) markHit(id);
    if (!prefersReducedMotion()) burst(tile.current ? centerOf(tile.current) : undefined, 90);
    // A browser plays no sound before the page's first tap: a hit found as Home loads gets its confetti only (a cheer
    // saved for the next tap would land on top of whatever that tap does). One that arrives later cheers at once.
    if (hasTapped()) sounds.play("success");
  }, [fresh]);
  if (!hits.length) return null;
  return (
    <section ref={tile} className="home-row hits-tile" aria-labelledby="hits-title" data-help="home-viral">
      <div className="home-row__intro">
        <h2 className="display-2" id="hits-title">
          A <em>hit</em>!
        </h2>
      </div>
      <div className={`hits-tile__body glass${lift(arriving)}`}>
        <ul className="hits-tile__list">
          {hits.map((h) => (
            <HitRow key={h.clipId} hit={h} onMade={() => void reload()} />
          ))}
        </ul>
        <details className="cr-fold hits-tile__fold">
          <summary className="cr-fold__q">
            <Icon name="info" size={18} />
            <span>Why</span>
            <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
          </summary>
          <div className="cr-fold__body">
            <p className="hits-tile__why">{whyWords(autoPostsHits(autoOn, hits))}</p>
          </div>
        </details>
      </div>
    </section>
  );
}

function HitRow({ hit, onMade }: { hit: ViralHit; onMade: () => void }) {
  const words = tileWords(hit);
  const toast = useToast();
  const press = usePressState();
  const [error, setError] = useState<string | null>(null);
  async function make(e: MouseEvent<HTMLButtonElement>) {
    if (press.state === "busy" || press.state === "done") return;
    const button = e.currentTarget;
    setError(null);
    try {
      await press.run(() => api().makeViral(hit.clipId));
      sendOff(button, sendTarget("jobs"));
      toast.success("Making 1 more like it!");
      onMade();
    } catch (err) {
      setError(friendlyMessage(err));
    }
  }
  const label = PLATFORM_LABEL[hit.platform];
  return (
    <li className="hits-tile__row" data-state={hit.state} data-platform={hit.platform}>
      <span className="hits-tile__cover" aria-hidden="true">
        <Cover clipId={hit.clipId} src={hit.coverUrl ?? null} />
      </span>
      <span className="hits-tile__text">
        {hit.hook ? <strong className="hits-tile__hook user-text">{hit.hook}</strong> : null}
        <span className="hits-tile__views">
          {typeof hit.views === "number" ? (
            <>
              <span className="hits-tile__num">
                <Roll n={hit.views} text={count(hit.views)} />
              </span>{" "}
              views on{" "}
            </>
          ) : (
            "On "
          )}
          <span className={`money-card__mark is-${hit.platform}`} aria-hidden="true">
            <PlatformMark platform={hit.platform} size={16} />
          </span>
          <span className="sr-only">{label}</span>
        </span>
        <span className="hits-tile__state">
          <Pill tone={hit.state === "ready" ? "success" : "neutral"}>{words.status}</Pill>
          {words.line ? <span className="hits-tile__line">{words.line}</span> : null}
        </span>
        {error ? (
          <span className="field__status is-bad" role="alert">
            {error}
          </span>
        ) : null}
      </span>
      {words.button ? (
        <span className="hits-tile__act">
          {words.button.make ? (
            <Button size="sm" icon="plus" className="press-once" loading={press.state === "busy"} onClick={(e) => void make(e)}>
              <PressLabel state={press.state} busy="Starting…" done="On its way">
                {words.button.label}
              </PressLabel>
            </Button>
          ) : (
            <LinkButton href={words.button.to!} size="sm" iconAfter="chevronRight">
              {words.button.label}
            </LinkButton>
          )}
        </span>
      ) : null}
    </li>
  );
}

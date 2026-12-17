// Settings › People › Let anyone connect (docs/CONTRACTS.md §110). Owner only. One folded section with the three
// reviews that let a person connect without the owner adding them by hand on each platform: Meta, Google and TikTok.
// Each has one word the owner sets (To do, Sent, Approved) and a link to its short list of steps in
// docs/APP_REVIEW_KITS.md. The word is only a memory aid: nothing in the app reads it. Submitting a review is the
// owner's alone; Clip Factory only prepares the words and the screencasts.
import { useState } from "react";
import { api } from "../../../api/index.ts";
import { friendlyMessage } from "../../../api/errors.ts";
import type { ReviewKey, ReviewWord, Reviews } from "../../../api/types.ts";
import { Icon } from "../../../components/Icon.tsx";
import { PlatformMark } from "../../../components/PlatformMark.tsx";
import { useToast } from "../../../components/Toasts.tsx";
import { Segmented, Skeleton } from "../../../components/ui.tsx";
import { useLoad } from "../../../lib/hooks.ts";

export const KITS_URL = "https://github.com/Lamo2real/clip-factory-legal/blob/main/docs/APP_REVIEW_KITS.md";

export const REVIEWS: { key: ReviewKey; name: string; line: string; anchor: string; marks: ("instagram" | "facebook" | "youtube" | "tiktok")[] }[] = [
  { key: "meta", name: "Meta", line: "Instagram and Facebook", anchor: "meta-instagram-and-facebook", marks: ["instagram", "facebook"] },
  { key: "google", name: "Google", line: "YouTube", anchor: "google-youtube", marks: ["youtube"] },
  { key: "tiktok", name: "TikTok", line: "Posting for everyone", anchor: "tiktok-content-posting", marks: ["tiktok"] },
];

export const WORDS: { value: ReviewWord; label: string }[] = [
  { value: "todo", label: "To do" },
  { value: "sent", label: "Sent" },
  { value: "approved", label: "Approved" },
];

export function ReviewsFold() {
  const { data, error, setData } = useLoad<Reviews>(() => api().getReviews(), "", "reviews");
  const toast = useToast();
  const [busy, setBusy] = useState<ReviewKey | null>(null);
  async function pick(key: ReviewKey, state: ReviewWord) {
    if (busy || !data || data[key] === state) return;
    const before = data;
    setData(() => ({ ...before, [key]: state }));
    setBusy(key);
    try {
      setData(() => ({ ...before, [key]: state }));
      const next = await api().setReview(key, state);
      setData(() => next);
    } catch (e) {
      setData(() => before);
      toast.error(friendlyMessage(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <details className="cr-fold people-reviews" data-people="reviews">
      <summary className="cr-fold__q">
        <Icon name="shield" size={18} />
        <span>The three reviews</span>
        <Icon name="chevronRight" size={18} className="icon cr-fold__chev act-turn" />
      </summary>
      <div className="cr-fold__body">
        <p className="people-reviews__line">
          Until these three pass, you add each person by hand on each platform. You send them. Clip Factory has the words and the videos ready.
        </p>
        {error && !data ? <p className="people-reviews__line">{error}</p> : null}
        {!data ? (
          <Skeleton className="line-skel" />
        ) : (
          <ul className="people-reviews__list" aria-label="The three reviews">
            {REVIEWS.map((r) => (
              <li key={r.key} className="people-review" data-review={r.key}>
                <div className="people-review__who">
                  <span className="people-review__marks" aria-hidden="true">
                    {r.marks.map((m) => (
                      <PlatformMark key={m} platform={m} size={22} />
                    ))}
                  </span>
                  <span className="people-review__text">
                    <strong>{r.name}</strong>
                    <span>{r.line}</span>
                  </span>
                  <a className="people-review__steps" href={`${KITS_URL}#${r.anchor}`} target="_blank" rel="noopener noreferrer">
                    Steps
                    <Icon name="external" size={16} />
                  </a>
                </div>
                <Segmented<ReviewWord> label={`${r.name} review`} value={data[r.key]} options={WORDS} onChange={(v) => void pick(r.key, v)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

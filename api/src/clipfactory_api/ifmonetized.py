"""The Stats page's "If you were monetized" (docs/CONTRACTS.md §122): what the views would have paid, as an estimate.

A hypothetical the owner asked for, never money: the Money page, clip pages and Money totals show only what a platform
reported (§25, ADR-47), and nothing here is added to or shown beside them. No platform publishes a fixed rate, so each
has a low, typical and high amount in US dollars per 1,000 public views of a short clip, taken from public sources as
of ``AS_OF``. Pure maths: ``kpis.py`` gives the views.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

Item = dict[str, Any]

AS_OF = "2026-12-24"
CURRENCY = "USD"
BOUNDS = ("low", "typical", "high")


@dataclass(frozen=True)
class Program:
    low: float  # US dollars per 1,000 views, like ``typical`` and ``high``
    typical: float
    high: float
    name: str
    sources: tuple[str, ...]
    min_clip_seconds: int | None = None  # shorter clips are not paid at all
    note: str | None = None  # "invite_only" | "not_in_country"


# In the order the page lists them.
PROGRAMS: dict[str, Program] = {
    "youtube": Program(
        0.01,
        0.05,
        0.10,
        "YouTube Partner Program",
        (
            "https://support.google.com/youtube/answer/12504220",
            "https://air.io/en/air-data-findings/youtube-shorts-rpm-vs-long-form-how-much-do-shorts-earn-in-2026",
        ),
    ),
    "tiktok": Program(
        0.15,
        0.34,
        0.85,
        "Creator Rewards",
        (
            "https://www.tiktok.com/legal/page/global/tiktok-creator-rewards-program-eea/en",
            "https://www.vidpal.ai/blog/tiktok-creator-rewards-rpm-how-much-per-1000-views-2026",
        ),
        min_clip_seconds=60,
        note="not_in_country",  # not open in Sweden
    ),
    "instagram": Program(
        0.01,
        0.03,
        0.15,
        "Reels bonus",
        (
            "https://creators.instagram.com/bonuses",
            "https://abondy.app/guides/instagram-monetization-countries",
        ),
        note="invite_only",
    ),
    "facebook": Program(
        0.01,
        0.05,
        0.30,
        "Content Monetization",
        (
            "https://creators.facebook.com/blog/new-tips-to-help-you-earn-on-facebook-content-monetization/",
            "https://insighthive.app/blog/how-much-do-facebook-reels-pay/",
        ),
        min_clip_seconds=10,
        note="invite_only",
    ),
    "x": Program(  # the least certain of the five
        0.003,
        0.01,
        0.10,
        "Original Content Rewards",
        (
            "https://help.x.com/en/using-x/original-content-rewards",
            "https://climbx.so/blog/x-original-content-rewards-3m-impressions",
        ),
    ),
}


def counts(platform: str, seconds: float | None) -> bool:
    """Whether a clip this long would be paid. Where there is a minimum, an unknown length counts as not paid."""
    minimum = PROGRAMS[platform].min_clip_seconds
    return minimum is None or (seconds is not None and seconds >= minimum)


def _usd(views: float, per_1000: float) -> float:
    return round(views / 1000 * per_1000, 6)  # fine enough that a single view is not 0


def _amounts(platform: str, views: float) -> dict[str, float]:
    program = PROGRAMS[platform]
    return {
        "low": _usd(views, program.low),
        "typical": _usd(views, program.typical),
        "high": _usd(views, program.high),
    }


def _sum(rows: list[dict[str, float]]) -> dict[str, float]:
    return {bound: round(sum((r[bound] for r in rows), 0.0), 6) for bound in BOUNDS}


def build(*, views: Mapping[str, int], paid: Mapping[str, int], lifetime_paid: Mapping[str, float] | None) -> Item:
    """``views``: what each platform gained in the window; ``paid``: how many of those would count;
    ``lifetime_paid``: the lifetime views that would count, per platform, or None when the stored posts cannot give an honest total."""
    rows: list[Item] = []
    for platform, program in PROGRAMS.items():
        seen = views.get(platform, 0)
        if seen <= 0:
            continue
        counted = paid.get(platform, 0)
        short = seen - counted
        rows.append(
            {
                "platform": platform,
                "views": seen,
                "paidViews": counted,
                **_amounts(platform, counted),
                "ratePer1000": program.typical,
                "minClipSeconds": program.min_clip_seconds,
                "tooShortViews": short,
                "ifLongerUsd": _usd(short, program.typical) if short > 0 else None,
                "program": program.name,
                "note": program.note,
                "sources": list(program.sources),
            }
        )
    all_time = None if lifetime_paid is None else _sum([_amounts(p, v) for p, v in lifetime_paid.items()])
    return {"asOf": AS_OF, "currency": CURRENCY, "total": _sum(rows), "allTime": all_time, "rows": rows}

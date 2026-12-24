"""Where a daily number is heading: the Stats page's forecast per platform (``GET /v1/stats``).

Pure maths over one series of daily values (oldest first, one value per day). No reads, no clock.

The method, in order:

1. Fewer than ``MIN_DAYS`` days: ``state "not_enough"`` with the days still needed. Nothing is guessed.
2. Two fits by least squares on the last ``MAX_DAYS`` days: a straight line (``linear``) and a straight line through
   the logarithm of the values (``exponential``, only when every value is above 0).
3. Each fit is tried on all but the last ``HOLDOUT`` days and scored on how far it misses those days (root mean square
   error, in the series' own units). The fit that misses less wins and is fitted again on every day.
4. The future starts at today's value and grows by the fitted daily step, damped by ``PHI`` per day, so growth slows
   and flattens instead of running to infinity (a damped trend).
   A fit can still run far past anything seen (a curve compounds, an old rise may have stopped), so the guess is also
   capped: at most today plus ``CAP_FACTOR`` times the recent daily gain (the smaller of the average gains over the
   last ``RECENT_DAYS``, so a spike followed by a flat week is not carried on), with the same damping. A curved fit's
   band is at most ``BAND_CAP`` times the guess. When the cap bites, the fit ran past anything seen: the band then
   reaches down to today (growth may stop) and up by no more than the guess's own gain.
5. An 80 % band from the spread of the fit's misses (their standard deviation), widening with the square root of the
   days ahead. An exponential fit's band is worked out on the log scale, so it is never below 0.

A cumulative series (total views, total likes) never goes down: its forecast and band never drop below today.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from datetime import date, timedelta
from typing import Any

Item = dict[str, Any]

MIN_DAYS = 14
MAX_DAYS = 90
HOLDOUT = 7
HORIZON = 90
PHI = 0.98
RECENT_DAYS = (7, 14)  # the recent daily gain is the smaller of these windows' averages
GROWTH_DAYS = 30  # the stated weekly growth is the guess's own average over its first month
CAP_FACTOR = 3.0  # a guess gains at most three times the recent daily gain
BAND_CAP = 2.0
Z80 = 1.2816  # the normal distribution's 90th percentile: 80 % of outcomes fall within +/- this many deviations


def _least_squares(ys: Sequence[float]) -> tuple[float, float]:
    """``(intercept, slope)`` of the best straight line through ``(0, ys[0]), (1, ys[1]), ...``."""
    n = len(ys)
    mean_x = (n - 1) / 2
    mean_y = sum(ys) / n
    sxx = sum((x - mean_x) ** 2 for x in range(n))
    sxy = sum((x - mean_x) * (y - mean_y) for x, y in enumerate(ys))
    slope = sxy / sxx if sxx else 0.0
    return mean_y - slope * mean_x, slope


def _damped_sum(h: int, phi: float = PHI) -> float:
    """``phi + phi^2 + ... + phi^h``: how many full daily steps ``h`` damped days add up to."""
    if h <= 0:
        return 0.0
    return phi * (1 - phi**h) / (1 - phi)


def _residual_std(ys: Sequence[float], intercept: float, slope: float) -> float:
    n = len(ys)
    if n < 3:
        return 0.0
    squares = sum((y - (intercept + slope * x)) ** 2 for x, y in enumerate(ys))
    return math.sqrt(squares / (n - 2))


def _project(method: str, last: float, slope: float, h: int) -> float:
    step = slope * _damped_sum(h)
    if method == "exponential":
        return last * math.exp(step)
    return last + step


def _rmse(method: str, train: Sequence[float], test: Sequence[float]) -> float:
    ys = [math.log(v) for v in train] if method == "exponential" else list(train)
    _, slope = _least_squares(ys)
    misses = [(_project(method, train[-1], slope, h) - actual) ** 2 for h, actual in enumerate(test, start=1)]
    return math.sqrt(sum(misses) / len(misses))


def pick_method(values: Sequence[float]) -> str:
    """``linear`` or ``exponential``: whichever misses the last ``HOLDOUT`` days less when fitted on the days before
    them. Exponential only when every value is above 0; a tie goes to the straight line (the plainer claim)."""
    train, test = values[:-HOLDOUT], values[-HOLDOUT:]
    linear = _rmse("linear", train, test)
    if any(v <= 0 for v in values):
        return "linear"
    return "exponential" if _rmse("exponential", train, test) < linear else "linear"


def _round(value: float) -> int:
    return round(value)


def forecast(
    values: Sequence[float],
    last_day: date,
    *,
    cumulative: bool = False,
    horizon: int = HORIZON,
) -> Item:
    """The forecast of one daily series ending on ``last_day``. Keys: ``state``, ``needDays``, ``now``, ``in30``,
    ``in90``, ``low30``, ``high30``, ``low90``, ``high90``, ``method``, ``growthPerWeek`` (a fraction: 0.1 is 10 % a
    week, the average of the guess's first ``GROWTH_DAYS`` days; None when the cap held that month back),
    ``capped`` (the cap or the band cap held back any of the days: the band then claims no odds), ``basedOnDays``, ``history`` (``{day, value}``, at most ``MAX_DAYS``) and
    ``future`` (``{day, value, low, high}``, ``horizon`` days)."""
    series = [float(v) for v in values][-MAX_DAYS:]
    n = len(series)
    first = last_day - timedelta(days=n - 1)
    history = [{"day": (first + timedelta(days=i)).isoformat(), "value": _round(v)} for i, v in enumerate(series)]
    out: Item = {
        "state": "not_enough",
        "needDays": max(MIN_DAYS - n, 0),
        "now": _round(series[-1]) if series else None,
        "in30": None,
        "in90": None,
        "low30": None,
        "high30": None,
        "low90": None,
        "high90": None,
        "method": None,
        "growthPerWeek": None,
        "capped": False,
        "basedOnDays": n,
        "history": history,
        "future": [],
    }
    if n < MIN_DAYS:
        return out
    method = pick_method(series)
    last = series[-1]
    if method == "exponential":
        logs = [math.log(v) for v in series]
        intercept, slope = _least_squares(logs)
        spread = _residual_std(logs, intercept, slope)
    else:
        intercept, slope = _least_squares(series)
        spread = _residual_std(series, intercept, slope)
    if cumulative and slope < 0:
        slope = 0.0  # a running total cannot shrink
    recent_gain = max(min((last - series[-1 - d]) / d for d in (min(w, n - 1) for w in RECENT_DAYS)), 0.0)
    days_ahead = range(1, horizon + 1)
    mids = [_project(method, last, slope, h) for h in days_ahead]
    caps = [last + CAP_FACTOR * recent_gain * _damped_sum(h) for h in days_ahead]
    over = [mid > cap + 1e-9 * max(abs(cap), 1.0) for mid, cap in zip(mids, caps, strict=True)]
    capped = any(over)
    future: list[Item] = []
    for h, fitted, cap in zip(days_ahead, mids, caps, strict=True):
        width = Z80 * spread * math.sqrt(h)
        if method == "exponential":
            down, up = fitted * -math.expm1(-width), fitted * math.expm1(width)
        else:
            down = up = width
        mid = min(fitted, cap)
        low, high = mid - down, mid + up
        if capped:
            low, high = min(low, last), min(high, mid + max(mid - last, 0.0))
        if method == "exponential":
            capped = capped or high > mid * BAND_CAP
            high = min(high, mid * BAND_CAP)
        floor = last if cumulative else 0.0
        value, low, high = max(mid, floor), max(low, floor), max(high, floor)
        day = (last_day + timedelta(days=h)).isoformat()
        future.append({"day": day, "value": _round(value), "low": _round(low), "high": _round(high)})

    month = min(GROWTH_DAYS, len(future))
    growth: float | None = None
    if month and last > 0 and not any(over[:month]):
        end = max(min(mids[month - 1], caps[month - 1]), last if cumulative else 0.0)
        growth = (end / last) ** (7 / month) - 1

    def at(h: int) -> Item | None:
        return future[h - 1] if len(future) >= h else None

    in30, in90 = at(30), at(90)
    out.update(
        {
            "state": "ok",
            "needDays": None,
            "now": _round(last),
            "in30": in30["value"] if in30 else None,
            "in90": in90["value"] if in90 else None,
            "low30": in30["low"] if in30 else None,
            "high30": in30["high"] if in30 else None,
            "low90": in90["low"] if in90 else None,
            "high90": in90["high"] if in90 else None,
            "method": method,
            "growthPerWeek": None if growth is None else round(growth, 4),
            "capped": capped,
            "future": future,
        }
    )
    return out

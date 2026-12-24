"""The Stats page's forecast (``forecast.py``): pure maths over one daily series."""

from __future__ import annotations

import math
from datetime import date

import pytest

from clipfactory_api import forecast as fc

LAST = date(2026, 11, 15)


def test_fewer_than_14_days_is_not_enough_and_says_how_many_more() -> None:
    out = fc.forecast([10, 20, 30, 40, 50], LAST)
    assert out["state"] == "not_enough"
    assert out["needDays"] == 9
    assert out["now"] == 50
    assert out["in30"] is None
    assert out["method"] is None
    assert out["future"] == []
    assert out["basedOnDays"] == 5
    assert out["history"][0] == {"day": "2026-11-11", "value": 10}
    assert out["history"][-1] == {"day": "2026-11-15", "value": 50}


def test_empty_series_is_not_enough() -> None:
    out = fc.forecast([], LAST)
    assert out["state"] == "not_enough"
    assert out["needDays"] == 14
    assert out["now"] is None
    assert out["history"] == []


def test_a_straight_line_is_picked_as_linear_and_damped() -> None:
    values = [100 + 10 * i for i in range(30)]
    out = fc.forecast(values, LAST, cumulative=True)
    assert out["state"] == "ok"
    assert out["needDays"] is None
    assert out["method"] == "linear"
    assert out["now"] == 390
    # Damped: 10 a day times phi + phi^2 + ... + phi^30, less than 30 full steps.
    expected30 = 390 + 10 * fc._damped_sum(30)
    assert out["in30"] == round(expected30)
    assert out["in30"] < 390 + 300
    assert out["in90"] == round(390 + 10 * fc._damped_sum(90))
    # A perfect line has no misses, so the band is the line itself.
    assert out["low30"] == out["in30"] == out["high30"]
    assert len(out["future"]) == 90
    assert out["future"][0]["day"] == "2026-11-16"
    assert out["future"][-1]["day"] == "2027-02-13"
    assert out["growthPerWeek"] == pytest.approx((expected30 / 390) ** (7 / 30) - 1, abs=1e-4)


def test_steady_growth_is_picked_as_exponential() -> None:
    values = [100 * 1.05**i for i in range(40)]
    out = fc.forecast(values, LAST, cumulative=True)
    assert out["method"] == "exponential"
    last = values[-1]
    month = math.exp(math.log(1.05) * fc._damped_sum(30))
    assert out["growthPerWeek"] == pytest.approx(month ** (7 / 30) - 1, abs=1e-3)
    assert out["in30"] == round(last * math.exp(math.log(1.05) * fc._damped_sum(30)))
    # The damping flattens it far below the undamped 5 % a day.
    assert out["in90"] < last * 1.05**90 / 10


def test_damping_flattens_growth_over_time() -> None:
    out = fc.forecast([10 * i for i in range(1, 31)], LAST)
    future = [f["value"] for f in out["future"]]
    first_month = future[29] - out["now"]
    third_month = future[89] - future[59]
    assert 0 < third_month < first_month


def test_band_widens_with_the_days_ahead_and_holds_the_middle() -> None:
    noisy = [100 + 5 * i + (8 if i % 2 else -8) for i in range(28)]
    out = fc.forecast(noisy, LAST)
    f = out["future"]
    assert all(row["low"] <= row["value"] <= row["high"] for row in f)
    assert (f[89]["high"] - f[89]["low"]) > (f[0]["high"] - f[0]["low"]) > 0
    assert out["low30"] < out["in30"] < out["high30"]
    assert out["low90"] < out["in90"] < out["high90"]


def test_a_running_total_never_forecasts_below_today() -> None:
    falling = [500 - 3 * i for i in range(20)]
    out = fc.forecast(falling, LAST, cumulative=True)
    assert all(row["low"] >= out["now"] and row["value"] >= out["now"] for row in out["future"])
    assert out["growthPerWeek"] == 0


def test_followers_can_fall_but_never_below_zero() -> None:
    falling = [100 - 6 * i for i in range(16)]
    out = fc.forecast(falling, LAST)
    assert out["in30"] < out["now"]
    assert all(row["low"] >= 0 for row in out["future"])
    assert out["growthPerWeek"] < 0


def test_zeros_never_take_the_exponential_fit() -> None:
    values = [0] * 10 + [1, 2, 4, 8, 16, 32, 64]
    assert fc.pick_method(values) == "linear"


def test_a_flat_series_stays_flat() -> None:
    out = fc.forecast([42] * 20, LAST)
    assert out["in30"] == out["in90"] == 42
    assert out["low90"] == out["high90"] == 42


def test_only_the_last_90_days_are_used() -> None:
    out = fc.forecast(list(range(200)), LAST)
    assert out["basedOnDays"] == 90
    assert len(out["history"]) == 90
    assert out["history"][0]["value"] == 110


def test_holdout_picks_the_fit_that_misses_less() -> None:
    # Linear for the first days, then it bends upwards: the curved fit misses the last week less.
    values = [float(2 ** (i / 4)) for i in range(30)]
    assert fc.pick_method(values) == "exponential"
    assert fc.pick_method([float(3 * i + 1) for i in range(30)]) == "linear"


@pytest.mark.parametrize(("days", "rate"), [(20, 1.3), (30, 1.15), (90, 1.1)])
@pytest.mark.parametrize("cumulative", [True, False])
def test_an_accelerating_series_stays_within_a_sane_multiple_of_now(days: int, rate: float, cumulative: bool) -> None:
    values = [100 * rate**i for i in range(days)]
    out = fc.forecast(values, LAST, cumulative=cumulative)
    now = out["now"]
    assert now <= out["in30"] <= 7 * now
    assert out["in30"] <= out["in90"] <= 12 * now
    assert all(row["low"] <= row["value"] <= row["high"] <= 2 * row["value"] + 1 for row in out["future"])


def test_growth_that_stopped_is_not_carried_on() -> None:
    values = [100 * 1.3**i for i in range(20)] + [100 * 1.3**19] * 15
    out = fc.forecast(values, LAST, cumulative=True)
    assert out["in90"] == out["now"]


def test_a_spike_then_a_flat_week_stays_near_now() -> None:
    values = [10_000.0] * 5 + [169_080.0 + 20 * i for i in range(10)]
    out = fc.forecast(values, LAST, cumulative=True)
    now = out["now"]
    assert now == 169_260
    assert now <= out["in30"] <= out["in90"] <= now * 1.03
    assert out["high90"] <= now * 1.05
    assert out["growthPerWeek"] is None


@pytest.mark.parametrize(("days", "rate"), [(20, 1.3), (30, 1.15)])
def test_a_capped_guess_states_no_growth_and_keeps_a_downside(days: int, rate: float) -> None:
    out = fc.forecast([100 * rate**i for i in range(days)], LAST, cumulative=True)
    assert out["growthPerWeek"] is None
    assert out["low30"] == out["now"] < out["in30"]
    assert out["low90"] == out["now"] < out["in90"]


@pytest.mark.parametrize("days", [30, 60])
def test_a_cap_that_starts_after_the_first_month_is_still_said(days: int) -> None:
    out = fc.forecast([1000 * 1.05**i for i in range(days)], LAST, cumulative=True)
    assert out["growthPerWeek"] is not None
    assert out["capped"] is True


def test_a_guess_the_cap_never_touched_is_not_capped() -> None:
    assert fc.forecast([100 + 10 * i for i in range(30)], LAST, cumulative=True)["capped"] is False

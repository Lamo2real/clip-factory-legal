"""The band sampler (owner request 2026-11-29, §45.55): the owner's own engine recording played at any rpm like a
racing game. The check (``engine_check``) cut the recording into up to 6 steady loops, each at its own rpm; here every
loop is read at its own speed (``rpm / its rpm``, 0.5x to 2x, times the pitch) and the two loops nearest the rpm are
crossfaded by rpm (equal power on a log scale).

The steps are exactly those of the web app's ``engine/engineBands.ts`` (the preview), so a video sounds like the
preview; the golden fixture ``engine/fixtures/engine-bands-golden.json`` (written by the TS side) keeps the two equal.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from typing import Any

import numpy as np

from .engine_sound import SR, _curve, _finish, _shifted_cumsum, add_pops, pop_times, rpm_at, throttle

MIN_SPEED = 0.5
MAX_SPEED = 2.0


def render_bands(
    bands: Sequence[tuple[float, np.ndarray]],
    spec: Mapping[str, Any],
    curve: Sequence[Sequence[float]] | None,
    seconds: float,
) -> np.ndarray:
    """``bands`` (``(rpm, samples at 48 kHz mono)``, any order) played along ``curve`` (``[[t, rpm], ...]``; ``None``
    is the spec's own ``rpm`` curve, or a steady idle) for ``seconds``, at the spec's idle, redline and pitch. Mono
    float32 at 48 kHz peaking at 0.9 (fade in 960 and out 1440 samples, no soft clip)."""
    n = max(1, round(float(seconds) * SR))
    usable = sorted(
        ((float(r), np.asarray(s, dtype=np.float64)) for r, s in bands if float(r) > 0 and np.asarray(s).size),
        key=lambda b: b[0],
    )
    if not usable:
        return np.zeros(n, dtype=np.float32)
    idle = float(spec.get("idleRpm") or 0)
    red = float(spec.get("redlineRpm") or 0)
    pitch = float(spec.get("pitch") or 1.0)
    t = np.arange(n, dtype=np.float64) / SR
    pts = [(float(p[0]), float(p[1])) for p in curve] if curve else _curve(spec)
    rpm = rpm_at(pts, t)
    load = np.clip((rpm - idle) / max(1.0, red - idle), 0.0, 1.0)
    rpms = np.array([b[0] for b in usable])
    safe = np.maximum(rpm, 1e-9)
    # which two neighbours play, and how much of each
    hi_i = np.clip(np.searchsorted(rpms, rpm, side="left"), 1, max(1, len(rpms) - 1))
    lo_i = hi_i - 1
    gains = np.zeros((len(usable), n), dtype=np.float64)
    if len(usable) == 1:
        gains[0] = 1.0
    else:
        lo_r, hi_r = rpms[lo_i], rpms[hi_i]
        w = np.log(safe / lo_r) / np.log(hi_r / lo_r)
        w = np.clip(w, 0.0, 1.0)
        cols = np.arange(n)
        gains[lo_i, cols] = np.cos(w * math.pi / 2)
        gains[hi_i, cols] = np.sin(w * math.pi / 2)
        below, above = rpm <= rpms[0], rpm >= rpms[-1]
        gains[:, below] = 0.0
        gains[0, below] = 1.0
        gains[:, above] = 0.0
        gains[-1, above] = 1.0
    out = np.zeros(n, dtype=np.float64)
    for k, (band_rpm, src) in enumerate(usable):
        g = gains[k]
        if not np.any(g):
            continue  # its read position still matters for later samples, but it is only read where it sounds
        step = np.clip(rpm / band_rpm, MIN_SPEED, MAX_SPEED) * pitch
        pos = np.mod(_shifted_cumsum(step), len(src))
        whole = np.floor(pos)
        frac = pos - whole
        j = whole.astype(np.int64) % len(src)
        nxt = j + 1
        nxt[nxt >= len(src)] = 0
        out += (src[j] + (src[nxt] - src[j]) * frac) * g
    th = throttle(spec, t)
    out *= 0.35 + 0.65 * load if th is None else 0.25 + 0.45 * load + 0.30 * th
    out[rpm < 1] = 0.0  # an electric car that stands still is silent
    add_pops(out, pop_times(spec), 0)  # the drive's overrun pops (seed 0), after the silence of a stopped motor
    return _finish(out, clip=False)

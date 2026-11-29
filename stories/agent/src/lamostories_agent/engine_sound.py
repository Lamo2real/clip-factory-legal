"""A vehicle's engine sound (owner request 2026-11-29): one of the built-in engines of ``engineSounds.json`` (the
engine folder's table, the single source the web app reads too), synthesized from its firing pattern at the owner's
idle, redline and pitch, along an rpm curve; or the owner's own uploaded sound, pitched with the revs.

The steps are exactly those of the web app's ``engine/engineSynth.ts`` (the play buttons), so a video sounds like the
preview; the golden fixture ``engine/fixtures/engine-golden.json`` keeps the two equal. Everything is float64 inside,
vectorized, and deterministic: the same spec, curve, length and seed give the same samples."""

from __future__ import annotations

import json
import math
from collections.abc import Mapping, Sequence
from functools import cache
from typing import Any

import numpy as np

from . import config

SR = 48_000
PEAK = 0.9
FADE_IN = 0.02
FADE_OUT = 0.03
CHUNK = 1 << 18  # samples per block of the pulse sums (keeps memory flat for a long bed)
_TWO_PI = 2 * math.pi
_M32 = np.uint64(0xFFFFFFFF)


@cache
def table() -> dict[str, Any]:
    """``engineSounds.json`` of the engine folder (read once)."""
    return json.loads((config.engine_dir() / "engineSounds.json").read_text(encoding="utf-8"))


def sounds() -> dict[str, dict[str, Any]]:
    return {str(s["id"]): s for s in table()["sounds"]}


def sound(sound_id: str) -> dict[str, Any]:
    """A built-in engine by id; an unknown id is the V8 muscle sound (``v8_cross``), never an error."""
    found = sounds()
    return found.get(sound_id) or found["v8_cross"]


def preview_curve(spec: Mapping[str, Any]) -> list[tuple[float, float]]:
    """The rev the play buttons play (the table's ``preview``) at this spec's idle and redline."""
    idle, red = float(spec.get("idleRpm") or 0), float(spec.get("redlineRpm") or 0)
    return [(float(t), red if str(which) == "redline" else idle) for t, which in table()["preview"]]


def rpm_at(curve: Sequence[Sequence[float]], t: np.ndarray) -> np.ndarray:
    """The rpm at each time ``t``: the first rpm before the first point, the last after the last, a smoothstep between
    two points; never below 0."""
    pts = [(float(p[0]), float(p[1])) for p in curve]
    if not pts:
        return np.zeros_like(t)
    ts = np.array([p[0] for p in pts], dtype=np.float64)
    rs = np.array([p[1] for p in pts], dtype=np.float64)
    out = np.full(t.shape, rs[-1], dtype=np.float64)
    out[t < ts[0]] = rs[0]
    seg = np.searchsorted(ts, t, side="right") - 1  # the point at or before t
    m = (seg >= 0) & (seg < len(pts) - 1)
    a = seg[m]
    ta, tb, ra, rb = ts[a], ts[a + 1], rs[a], rs[a + 1]
    u = (t[m] - ta) / np.where(tb > ta, tb - ta, 1.0)
    s = u * u * (3 - 2 * u)
    out[m] = ra + (rb - ra) * s
    return np.maximum(out, 0.0)


def noise(n: int, seed: int, start: int = 0) -> np.ndarray:
    """The counter-hash noise ``N(i)`` in [-1, 1) for samples ``start .. start+n-1`` (the TS one bit for bit)."""
    i = np.arange(start, start + n, dtype=np.uint64)
    base = np.uint64((int(seed) * 40503 + 0x9E3779B9) % (1 << 32))
    h = (i * np.uint64(2654435761) + base) & _M32
    h ^= h >> np.uint64(16)
    h = (h * np.uint64(0x85EBCA6B)) & _M32
    h ^= h >> np.uint64(13)
    h = (h * np.uint64(0xC2B2AE35)) & _M32
    h ^= h >> np.uint64(16)
    return h.astype(np.float64) / 2147483648.0 - 1.0


def _curve(spec: Mapping[str, Any]) -> list[tuple[float, float]]:
    raw = spec.get("rpm")
    pts: list[tuple[float, float]] = []
    if isinstance(raw, list | tuple):
        for p in raw:
            if isinstance(p, list | tuple) and len(p) >= 2:
                pts.append((float(p[0]), float(p[1])))
    return pts or [(0.0, float(spec.get("idleRpm") or 0))]


POP_S = 0.04
POP_DECAY = 0.006
POP_GAIN = 0.6
MAX_POPS = 64


def throttle(spec: Mapping[str, Any], t: np.ndarray) -> np.ndarray | None:
    """The drive's throttle (§C/§D of round 3: ``spec.load``, ``[[t, 0..1], ...]``) at each time ``t``, linear between
    two points and the nearest end outside; ``None`` when the spec has no ``load`` (an old event sounds as before)."""
    raw = spec.get("load")
    if not isinstance(raw, list | tuple):
        return None
    pts = sorted(
        (float(p[0]), min(1.0, max(0.0, float(p[1])))) for p in raw if isinstance(p, list | tuple) and len(p) >= 2
    )
    if not pts:
        return None
    return np.interp(t, [p[0] for p in pts], [p[1] for p in pts])


def pop_times(spec: Mapping[str, Any]) -> list[float]:
    """The overrun pops of the drive (``spec.pops``, seconds; at most 64)."""
    raw = spec.get("pops")
    if not isinstance(raw, list | tuple):
        return []
    return [float(p) for p in raw[:MAX_POPS] if isinstance(p, int | float) and not isinstance(p, bool) and p >= 0]


def add_pops(x: np.ndarray, pops: Sequence[float], seed: int) -> None:
    """Each pop at ``tp``: ``0.6 × exp(−(t − tp)/0.006) × N(i)`` for ``t`` in ``[tp, tp + 0.04)``, added in place."""
    n = len(x)
    for tp in pops:
        a = max(0, math.ceil(tp * SR))
        b = min(n, math.ceil((tp + POP_S) * SR))
        if b <= a:
            continue
        i = np.arange(a, b, dtype=np.float64)
        x[a:b] += POP_GAIN * np.exp(-(i / SR - tp) / POP_DECAY) * noise(b - a, seed, a)


def _finish(x: np.ndarray, *, clip: bool) -> np.ndarray:
    """Step 8: (soft clip at peak 1), 20 ms fade in and 30 ms fade out, then peak 0.9, as float32."""
    m = float(np.max(np.abs(x))) if x.size else 0.0
    if m < 1e-12:
        return np.zeros(x.shape, dtype=np.float32)
    if clip:
        x = np.tanh(1.5 * (x / m)) / math.tanh(1.5)
    n = len(x)
    a, r = min(n, round(FADE_IN * SR)), min(n, round(FADE_OUT * SR))
    x[:a] *= np.arange(a, dtype=np.float64) / a  # 0, 1/a, ... (the first sample is silent)
    x[n - r :] *= np.arange(r - 1, -1, -1, dtype=np.float64) / r  # ..., 1/r, 0 (the last sample is silent)
    m = float(np.max(np.abs(x)))
    if m < 1e-12:
        return np.zeros(x.shape, dtype=np.float32)
    return (x * (PEAK / m)).astype(np.float32)


def _shifted_cumsum(inc: np.ndarray) -> np.ndarray:
    """``out[i] = inc[0] + ... + inc[i-1]`` (``out[0] = 0``), summed in order like a running float64 total."""
    out = np.empty_like(inc)
    if inc.size:
        out[0] = 0.0
        np.cumsum(inc[:-1], out=out[1:])
    return out


def render(
    spec: Mapping[str, Any], seconds: float, seed: int, own: tuple[np.ndarray, float] | None = None
) -> np.ndarray:
    """The engine of ``spec`` (a VehicleEngine, with an optional ``rpm`` curve: missing is a steady idle) for
    ``seconds``, mono float32 at 48 kHz peaking at 0.9. ``own`` is the owner's own sound for ``spec.ownSoundId``
    (samples at 48 kHz, recorded rpm); without it the built-in ``spec.sound`` plays."""
    n = max(1, round(float(seconds) * SR))
    idle = float(spec.get("idleRpm") or 0)
    red = float(spec.get("redlineRpm") or 0)
    pitch = float(spec.get("pitch") or 1.0)
    t = np.arange(n, dtype=np.float64) / SR
    rpm = rpm_at(_curve(spec), t)
    load = np.clip((rpm - idle) / max(1.0, red - idle), 0.0, 1.0)
    th = throttle(spec, t)
    amp = 0.35 + 0.65 * load if th is None else 0.25 + 0.45 * load + 0.30 * th
    if own is not None and np.asarray(own[0]).size:
        src = np.asarray(own[0], dtype=np.float64)
        step = np.maximum(0.05, rpm / max(1.0, float(own[1]))) * pitch
        pos = _shifted_cumsum(step)
        whole = np.floor(pos)
        frac = pos - whole
        j = np.mod(whole, len(src)).astype(np.int64)
        k = j + 1
        k[k >= len(src)] = 0
        out = (src[j] + (src[k] - src[j]) * frac) * amp
        return _finish(out, clip=False)

    e = sound(str(spec.get("sound") or ""))
    rps = rpm / 60
    theta = _shifted_cumsum(rps * 360 / SR)
    fire = [float(f) for f in e.get("fire") or []]
    gains = [float(g) for g in e.get("gains") or []]
    cycle = float(e.get("cycleDeg") or 720)
    out = np.zeros(n, dtype=np.float64)

    if fire:
        nf = len(fire)
        res = [(float(r["hz"]), float(r["decayMs"]) / 1000, float(r["gain"])) for r in e.get("res") or []]
        clat = e.get("clatter")
        n_amt = float(e.get("noise") or 0)
        for lo in range(0, n, CHUNK):
            hi = min(n, lo + CHUNK)
            dps = rps[lo:hi] * 360
            live = dps >= 1e-6
            safe = np.where(live, dps, 1.0)
            cyc = cycle / safe
            spacing = cyc / nf
            cap = np.minimum(0.9 * spacing, cyc / 5)
            c = np.mod(theta[lo:hi], cycle)
            ld = load[lo:hi]
            bend = 1 + 0.35 * ld if th is None else 1 + 0.25 * ld + 0.15 * th[lo:hi]
            acc = np.zeros(hi - lo, dtype=np.float64)
            comb = np.zeros(hi - lo, dtype=np.float64)
            d0 = np.minimum(0.004, cap)
            for kk, f in enumerate(fire):
                g = gains[kk] if kk < len(gains) else 1.0
                age_deg = np.fmod(c - f, cycle)
                age_deg = np.fmod(np.where(age_deg < 0, age_deg + cycle, age_deg), cycle)
                age = age_deg / safe
                for hz, decay, gain in res:
                    d = np.minimum(decay, cap)
                    fr = hz * pitch * bend
                    acc += g * gain * np.exp(-age / d) * np.sin(_TWO_PI * fr * age)
                if n_amt:
                    comb += g * np.exp(-age / d0)
                if clat:
                    dc = np.minimum(float(clat["decayMs"]) / 1000, cap)
                    acc += (
                        float(clat["gain"]) * g * np.exp(-age / dc) * np.sin(_TWO_PI * float(clat["hz"]) * pitch * age)
                    )
            if n_amt:
                burst = n_amt * comb if th is None else n_amt * comb * (0.6 + 0.8 * th[lo:hi])
                acc += burst * noise(hi - lo, seed, lo)
            out[lo:hi] += np.where(live, acc, 0.0)
        body = [float(b) for b in e.get("body") or []]
        if body:
            phi = _TWO_PI * theta / cycle * nf
            for h, w in enumerate(body, start=1):
                out += w * 0.5 * np.sin(h * phi)
    for w in e.get("whine") or []:
        phi_w = _TWO_PI * theta / 360 * float(w["order"]) * pitch
        out += float(w["gain"]) * (0.15 + 0.85 * load) * np.sin(phi_w)
    hiss = float(e.get("hiss") or 0)
    if hiss:
        out += hiss * (0.3 + 0.7 * load) * noise(n, seed)
    out *= amp
    if not fire:
        out *= np.minimum(1.0, rpm / 500)
    add_pops(out, pop_times(spec), seed)
    return _finish(out, clip=True)

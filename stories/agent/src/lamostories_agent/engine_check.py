"""The check of the owner's own engine recording (owner request 2026-11-29, §45.55): is it a clean engine sound, at
which rpm does it run over time, and which steady stretches make good loops for the band sampler (``engine_bands``).

Numpy only (ffmpeg decodes before this). The steps:

1. Gates on the decoded mono 48 kHz samples (at most the first 180 s): shorter than 8 s is ``too_short``, an RMS
   under -45 dBFS ``too_quiet``, more than 0.3 % of samples at full scale (or a run of 4 equal peak samples)
   ``clipped``.
2. The rpm track: frames of 0.4 s (Hann) every 0.05 s. The engine type (``like``, an ``engineSounds.json`` id) says
   how many pulses one crank turn makes (fires x 360 / cycle degrees: a 4-stroke V8 4, a 2-rotor rotary 2, a single
   0.5; an electric motor its strongest whine order). Each candidate rpm (300 to 20,000 in 1 % steps, or the owner's
   "It revs from .. to .." +-25 %) is scored by the harmonic sum of the magnitude spectrum at k x f0 (k = 1..8,
   weights 1/k) minus the same sum half a harmonic off (the odd harmonics of f0/2), so an octave too high never wins.
   A frame is kept when the energy on the harmonic comb of its best rpm (above what a flat noise would put there) is
   at least 0.25 of its energy in 30..4000 Hz. The kept track is median-filtered over 5 frames.
3. ``too_windy`` when the energy under 60 Hz off the firing harmonics is more than 0.55 of the frames' energy; ``not_engine`` when fewer than
   30 % of the frames (or less than 1.5 s of them) are kept.
4. Bands: runs of kept frames within +-3 % of their median rpm for at least 0.6 s, grouped by rpm (closer than 8 % is
   the same band: the steadiest, longest one stays), up to 6 spread over the range (idle and the highest first). Each
   band is the best <= 2 s of its run, cut on rising zero crossings a whole number of engine cycles apart and made
   loopable with a 40 ms equal-power crossfade of what follows its end into its start, peak 0.9.
"""

from __future__ import annotations

import io
import math
import wave
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from . import engine_sound
from .util import log

SR = engine_sound.SR
MAX_SECONDS = 180.0
MIN_SECONDS = 8.0
QUIET_DBFS = -45.0
CLIP_LEVEL = 0.985
CLIP_SHARE = 0.003
CLIP_RUN = 4
HOP_S = 0.05
WIN_S = 0.4
NFFT = 1 << 15  # 1.46 Hz bins at 48 kHz
F_TOP = 8000.0  # the highest frequency a harmonic is looked up at
LOG_F0 = 2.0  # the log spectrum's lowest frequency
LOG_STEP = 1.005
BAND_LO, BAND_HI = 30.0, 4000.0
WIND_HZ = 60.0
WIND_SHARE = 0.55
RPM_LO, RPM_HI = 300.0, 20000.0
RPM_STEP = 1.01
HARMONICS = 8
HARMONICITY = 0.25
KEEP_SHARE = 0.30
KEEP_SECONDS = 1.5
STEADY = 0.03
STEADY_S = 0.6
SAME_BAND = 0.08
MAX_BANDS = 6
LOOP_S = 2.0
XFADE_S = 0.04
PEAK = 0.9
CHUNK_FRAMES = 96

PROBLEMS = ("too_short", "too_quiet", "clipped", "too_windy", "not_engine", "no_audio", "unreadable")


@dataclass
class Band:
    rpm: int
    samples: np.ndarray  # float32 at 48 kHz mono, loopable, peak 0.9

    @property
    def seconds(self) -> float:
        return round(len(self.samples) / SR, 3)


@dataclass
class Check:
    problem: str | None = None
    bands: list[Band] = field(default_factory=list)
    numbers: dict[str, Any] = field(default_factory=dict)  # every gate's numbers (logged)
    track: np.ndarray | None = None  # the rpm of each frame (nan where not kept), for tests
    kept: np.ndarray | None = None

    @property
    def rpm_min(self) -> int | None:
        return min(b.rpm for b in self.bands) if self.bands else None

    @property
    def rpm_max(self) -> int | None:
        return max(b.rpm for b in self.bands) if self.bands else None


def pulses_per_rev(like: str) -> float:
    """How many firing pulses one crank turn makes for this engine type (an unknown type is the V8 muscle one)."""
    e = engine_sound.sound(str(like or ""))
    fire = e.get("fire") or []
    if fire:
        return len(fire) * 360.0 / float(e.get("cycleDeg") or 720)
    whine = e.get("whine") or []
    if whine:  # an electric motor: its strongest whine order is the "firing" order
        return float(max(whine, key=lambda w: float(w.get("gain") or 0)).get("order") or 6)
    return 4.0


def cycle_seconds(like: str, rpm: float) -> float:
    """One whole firing pattern (``cycleDeg`` of crank turn) at this rpm."""
    e = engine_sound.sound(str(like or ""))
    return float(e.get("cycleDeg") or 720) / 360.0 / max(1.0, rpm / 60.0)


def analyse(
    x: np.ndarray, like: str, hint: tuple[float, float] | None = None, *, max_seconds: float = MAX_SECONDS
) -> Check:
    """The whole check of mono 48 kHz samples (see the module's steps)."""
    x = np.asarray(x, dtype=np.float64)[: round(max_seconds * SR)]
    numbers: dict[str, Any] = {"like": like, "seconds": round(len(x) / SR, 2)}
    out = Check(numbers=numbers)
    problem = gates(x, numbers)
    if problem:
        out.problem = problem
        _log(out)
        return out
    ppr = pulses_per_rev(like)
    track, kept, hness, low_share = rpm_track(x, ppr, hint)
    out.track, out.kept = track, kept
    n_frames = len(track)
    n_kept = int(kept.sum())
    numbers.update(
        frames=n_frames,
        kept=n_kept,
        keptShare=round(n_kept / max(1, n_frames), 3),
        harmonicity=round(float(np.median(hness)) if hness.size else 0.0, 3),
    )
    sound = low_share[kept] if n_kept >= KEEP_SHARE * n_frames and n_kept else low_share[low_share >= 0]
    wind = float(np.mean(sound)) if sound.size else 0.0
    numbers["wind"] = round(wind, 3)
    if wind > WIND_SHARE:
        out.problem = "too_windy"
    elif n_kept < KEEP_SHARE * n_frames or n_kept * HOP_S < KEEP_SECONDS:
        out.problem = "not_engine"
    else:
        out.bands = make_bands(x, track, kept, like)
        numbers["bands"] = [b.rpm for b in out.bands]
        if not out.bands:
            out.problem = "not_engine"
    _log(out)
    return out


def _log(c: Check) -> None:
    log("info", "stories.engine_check", problem=c.problem, **c.numbers)


# --- 1. gates -----------------------------------------------------------------------------------------------------


def gates(x: np.ndarray, numbers: dict[str, Any]) -> str | None:
    seconds = len(x) / SR
    if seconds < MIN_SECONDS:
        return "too_short"
    rms = float(np.sqrt(np.mean(x * x)))
    numbers["rmsDbfs"] = round(20 * math.log10(rms), 1) if rms > 0 else -200.0
    if numbers["rmsDbfs"] < QUIET_DBFS:
        return "too_quiet"
    a = np.abs(x)
    share = float(np.mean(a >= CLIP_LEVEL))
    numbers["clipShare"] = round(share, 5)
    run = longest_peak_run(x)
    numbers["peakRun"] = run
    if share > CLIP_SHARE or run >= CLIP_RUN:
        return "clipped"
    return None


def longest_peak_run(x: np.ndarray) -> int:
    """The longest run of equal samples at the file's own peak (a flat top: clipped somewhere before the file)."""
    peak = float(np.max(np.abs(x))) if x.size else 0.0
    if peak < 0.25:
        return 0  # a quiet file's top is never a clip
    best = 0
    for sign in (1.0, -1.0):
        at = (x * sign) >= peak - 1e-7
        if not at.any():
            continue
        d = np.diff(np.concatenate(([0], at.astype(np.int8), [0])))
        starts, ends = np.flatnonzero(d == 1), np.flatnonzero(d == -1)
        best = max(best, int(np.max(ends - starts)))
    return best


# --- 2. the rpm track ---------------------------------------------------------------------------------------------


def candidates(hint: tuple[float, float] | None) -> np.ndarray:
    lo, hi = RPM_LO, RPM_HI
    if hint is not None:
        a, b = sorted((float(hint[0]), float(hint[1])))
        if b > 0:
            lo, hi = max(RPM_LO, a * 0.75), min(RPM_HI, b * 1.25)
            if hi <= lo:
                lo, hi = RPM_LO, RPM_HI
    n = math.floor(math.log(hi / lo) / math.log(RPM_STEP)) + 1
    return np.asarray(lo * RPM_STEP ** np.arange(n), dtype=np.float64)


def rpm_track(
    x: np.ndarray, ppr: float, hint: tuple[float, float] | None
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Per frame: the rpm (nan where not kept, median-filtered), kept, the harmonicity, and the share of energy under
    60 Hz (-1 for a silent frame)."""
    win, hop = round(WIN_S * SR), round(HOP_S * SR)
    if len(x) < win:
        z = np.zeros(0)
        return z, z.astype(bool), z, z
    frames = np.lib.stride_tricks.sliding_window_view(x, win)[::hop]
    n_frames = len(frames)
    df = SR / NFFT
    n_bins = int(F_TOP / df) + 2
    freqs = np.arange(n_bins) * df
    hann = np.hanning(win)
    rpms = candidates(hint)
    f0 = rpms / 60.0 * ppr
    ks = np.arange(1, HARMONICS + 1, dtype=np.float64)
    weights = 1.0 / ks

    # the magnitude spectrum on a log axis (0.5 % bins, each the loudest linear bin in it), so a harmonic of a
    # candidate 1 % off the true rpm still lands on its peak, whatever the frequency
    n_log = int(math.log(F_TOP / LOG_F0) / math.log(LOG_STEP)) + 2
    centres = LOG_F0 * LOG_STEP ** (np.arange(n_log) + 0.5)
    c_pos = np.clip(centres / df, 0, n_bins - 2)
    c_i0 = np.floor(c_pos).astype(np.int64)
    c_fr = c_pos - c_i0
    lin = np.flatnonzero(freqs >= LOG_F0)
    which = np.floor(np.log(freqs[lin] / LOG_F0) / math.log(LOG_STEP)).astype(np.int64)
    keep_lin = which < n_log
    lin, which = lin[keep_lin], which[keep_lin]
    firsts = np.flatnonzero(np.concatenate(([True], which[1:] != which[:-1])))
    groups = which[firsts]

    def lookup(fr: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        pos = np.log(np.maximum(fr, LOG_F0) / LOG_F0) / math.log(LOG_STEP) - 0.5
        i0 = np.clip(np.floor(pos).astype(np.int64), 0, n_log - 2)
        valid = ((fr < F_TOP) & (fr >= LOG_F0)).astype(np.float64)
        return i0, valid

    h_i, h_v = lookup(f0[:, None] * ks[None, :])
    b_i, b_v = lookup(f0[:, None] * (ks[None, :] - 0.5))
    band = (freqs >= BAND_LO) & (freqs <= BAND_HI)
    band_f = freqs[band]
    low = freqs < WIND_HZ
    top = freqs <= BAND_HI

    best_rpm = np.zeros(n_frames)
    hness = np.zeros(n_frames)
    low_share = np.full(n_frames, -1.0)
    for lo in range(0, n_frames, CHUNK_FRAMES):
        chunk = frames[lo : lo + CHUNK_FRAMES] * hann
        spec = np.fft.rfft(chunk, n=NFFT, axis=1)[:, :n_bins]
        power = spec.real**2 + spec.imag**2
        mag = np.sqrt(power)

        logm = mag[:, c_i0] * (1 - c_fr) + mag[:, c_i0 + 1] * c_fr
        pooled = np.maximum.reduceat(mag[:, lin], firsts, axis=1)
        logm[:, groups] = np.maximum(logm[:, groups], pooled)

        def harm(i0: np.ndarray, valid: np.ndarray, m: np.ndarray = logm) -> np.ndarray:
            v = np.maximum(m[:, i0], m[:, i0 + 1])  # (frames, candidates, harmonics)
            return np.asarray((v * valid) @ weights)

        score = harm(h_i, h_v) - harm(b_i, b_v)
        b = np.argmax(score, axis=1)
        # a parabola through the best and its neighbours: the rpm between two 1 % steps
        bm, bp = np.clip(b - 1, 0, len(rpms) - 1), np.clip(b + 1, 0, len(rpms) - 1)
        rows = np.arange(len(b))
        s0, sm, sp = score[rows, b], score[rows, bm], score[rows, bp]
        den = sm - 2 * s0 + sp
        delta = np.where((den < 0) & (bm != b) & (bp != b), 0.5 * (sm - sp) / np.where(den < 0, den, -1), 0.0)
        r = rpms[b] * RPM_STEP ** np.clip(delta, -0.5, 0.5)
        best_rpm[lo : lo + len(b)] = r
        hness[lo : lo + len(b)] = harmonicity(power[:, band], band_f, r / 60.0 * ppr, df)
        total = power[:, top].sum(axis=1)
        off = ~comb(freqs[low], r / 60.0 * ppr, df)  # an engine's own low firing harmonics are not wind
        share = np.where(total > 1e-12, (power[:, low] * off).sum(axis=1) / np.maximum(total, 1e-30), -1.0)
        low_share[lo : lo + len(b)] = share
    kept = hness >= HARMONICITY
    track = np.where(kept, best_rpm, np.nan)
    return median5(track, kept), kept, hness, low_share


def comb(freqs: np.ndarray, f0: np.ndarray, df: float) -> np.ndarray:
    """Per frame, which bins lie on the harmonics of its f0 (within 1.5 % of f0, at least 2.5 bins)."""
    phase = freqs[None, :] / f0[:, None]
    k = np.rint(phase)
    tol = np.maximum(2.5 * df, 0.015 * f0)[:, None]
    return np.asarray((np.abs(phase - k) * f0[:, None] <= tol) & (k >= 1))


def harmonicity(power: np.ndarray, freqs: np.ndarray, f0: np.ndarray, df: float) -> np.ndarray:
    """The share of each frame's energy (30..4000 Hz) on the harmonic comb of its f0, above what a flat noise puts on
    the same comb (0 for noise, near 1 for a clean engine)."""
    on = comb(freqs, f0, df)
    total = power.sum(axis=1)
    raw = np.where(total > 1e-12, (power * on).sum(axis=1) / np.maximum(total, 1e-30), 0.0)
    flat = on.mean(axis=1)
    return np.asarray(np.clip((raw - flat) / np.maximum(1e-9, 1 - flat), 0.0, 1.0))


def median5(track: np.ndarray, kept: np.ndarray) -> np.ndarray:
    """A 5-frame median over the kept frames (the others stay nan)."""
    if not track.size:
        return track
    padded = np.concatenate((np.full(2, np.nan), track, np.full(2, np.nan)))
    view = np.lib.stride_tricks.sliding_window_view(padded, 5)
    out = np.full(track.shape, np.nan)
    if kept.any():
        out[kept] = np.nanmedian(view[kept], axis=1)
    return out


# --- 4. bands -----------------------------------------------------------------------------------------------------


@dataclass
class Stretch:
    start: int  # first frame
    end: int  # one past the last frame
    rpm: float
    spread: float  # (max - min) / median

    @property
    def seconds(self) -> float:
        return (self.end - self.start) * HOP_S

    @property
    def quality(self) -> float:
        return min(self.seconds, LOOP_S) * (1 - self.spread / (2 * STEADY))


def stretches(track: np.ndarray, kept: np.ndarray) -> list[Stretch]:
    """Runs of kept frames that stay within +-3 % of their median for at least 0.6 s (greedy, longest first)."""
    need = round(STEADY_S / HOP_S)
    out: list[Stretch] = []
    i, n = 0, len(track)
    while i < n:
        if not kept[i]:
            i += 1
            continue
        j = i + 1
        lo_v = hi_v = track[i]
        while j < n and kept[j]:
            v = track[j]
            lo2, hi2 = min(lo_v, v), max(hi_v, v)
            med = float(np.median(track[i : j + 1]))
            if hi2 > med * (1 + STEADY) or lo2 < med * (1 - STEADY):
                break
            lo_v, hi_v = lo2, hi2
            j += 1
        if j - i >= need:
            seg = track[i:j]
            med = float(np.median(seg))
            out.append(Stretch(i, j, med, float((seg.max() - seg.min()) / med)))
            i = j
        else:
            i += 1
    return out


def best_window(s: Stretch, track: np.ndarray) -> Stretch:
    """The steadiest <= 2 s of a stretch."""
    size = round(LOOP_S / HOP_S)
    if s.end - s.start <= size:
        return s
    best: Stretch | None = None
    for a in range(s.start, s.end - size + 1, 2):
        seg = track[a : a + size]
        med = float(np.median(seg))
        c = Stretch(a, a + size, med, float((seg.max() - seg.min()) / med))
        if best is None or c.spread < best.spread:
            best = c
    return best or s


def pick(stretch_list: list[Stretch]) -> list[Stretch]:
    """One stretch per band (closer than 8 % in rpm is the same band; the best stays), then up to 6 spread over the
    range: the idle and the highest first, then each next one the farthest (on a log scale) from those picked."""
    groups: list[Stretch] = []
    for s in sorted(stretch_list, key=lambda s: -s.quality):
        if all(abs(math.log(s.rpm / g.rpm)) >= SAME_BAND for g in groups):
            groups.append(s)
    if len(groups) <= MAX_BANDS:
        return sorted(groups, key=lambda s: s.rpm)
    by_rpm = sorted(groups, key=lambda s: s.rpm)
    chosen = [by_rpm[0], by_rpm[-1]]
    rest = by_rpm[1:-1]
    while len(chosen) < MAX_BANDS and rest:
        far = max(rest, key=lambda s: min(abs(math.log(s.rpm / c.rpm)) for c in chosen))
        chosen.append(far)
        rest.remove(far)
    return sorted(chosen, key=lambda s: s.rpm)


def make_bands(x: np.ndarray, track: np.ndarray, kept: np.ndarray, like: str) -> list[Band]:
    win, hop = round(WIN_S * SR), round(HOP_S * SR)
    out: list[Band] = []
    for s in pick([best_window(s, track) for s in stretches(track, kept)]):
        a = s.start * hop + win // 2 - hop // 2  # the frames' centres
        b = min(len(x), (s.end - 1) * hop + win // 2 + hop // 2)
        loop = make_loop(x[a:b], cycle_seconds(like, s.rpm))
        if loop is not None:
            out.append(Band(round(s.rpm), loop))
    return out


def rising_zeros(seg: np.ndarray) -> np.ndarray:
    return np.flatnonzero((seg[:-1] < 0) & (seg[1:] >= 0)) + 1


def make_loop(seg: np.ndarray, cycle_s: float) -> np.ndarray | None:
    """A seamless loop of ``seg``: from a rising zero crossing to one a whole number of engine cycles later (when the
    stretch holds one; else one of the last that leave room; the gentlest of those), what follows the end crossfaded (40 ms, equal power) into
    the start, peak 0.9."""
    xf = round(XFADE_S * SR)
    zeros = rising_zeros(seg)
    if len(zeros) < 2:
        return None
    s0 = int(zeros[0])
    ends = zeros[(zeros + xf <= len(seg)) & (zeros - s0 >= max(2 * xf, round(0.25 * SR)))]
    if not ends.size:
        return None
    period = round(cycle_s * SR)
    room = int(ends[-1]) - s0
    if period > 0 and room >= period:
        whole = room // period
        targets = s0 + np.arange(max(1, whole - 7), whole + 1) * period  # the last few whole numbers of cycles
        near = ends[np.min(np.abs(ends[:, None] - targets[None, :]), axis=1) <= max(48, period // 10)]
        if not near.size:
            target = s0 + whole * period
            near = ends[[int(np.argmin(np.abs(ends - target)))]]
    else:
        near = ends[ends >= ends[-1] - round(0.05 * SR)]
    # of the crossings that fit, the gentlest one: the step across the loop point is the smallest the sound has there
    e = int(near[np.argmin(np.abs(seg[near] - seg[near - 1]))])
    loop = seg[s0:e].astype(np.float64)
    i = np.arange(xf, dtype=np.float64) / xf
    loop[:xf] = loop[:xf] * np.sin(i * math.pi / 2) + seg[e : e + xf] * np.cos(i * math.pi / 2)
    m = float(np.max(np.abs(loop)))
    if m < 1e-9:
        return None
    return (loop * (PEAK / m)).astype(np.float32)


# --- an own effect (round 3: a sound of kind ``sfx``) ---------------------------------------------------------------

SFX_SILENCE_DBFS = -50.0  # leading and trailing samples under this are cut
SFX_MAX_SECONDS = 8.0
SFX_MIN_SECONDS = 0.1


@dataclass
class Effect:
    problem: str | None = None
    samples: np.ndarray | None = None  # float32 at 48 kHz mono, peak 0.9

    @property
    def seconds(self) -> float:
        return round(len(self.samples) / SR, 3) if self.samples is not None else 0.0


def effect_clip(x: np.ndarray) -> Effect:
    """An own effect (a horn, a door, a skid): the silence before and after it (under -50 dBFS) cut, at most 8 s,
    peak 0.9. ``too_quiet`` when nothing is above the silence or the kept sound's RMS is under -45 dBFS,
    ``too_short`` when under 0.1 s is left."""
    x = np.asarray(x, dtype=np.float64)
    floor = 10 ** (SFX_SILENCE_DBFS / 20)
    loud = np.flatnonzero(np.abs(x) >= floor) if x.size else np.zeros(0, dtype=np.int64)
    if not loud.size:
        out = Effect("too_quiet")
    else:
        seg = x[int(loud[0]) : int(loud[-1]) + 1][: round(SFX_MAX_SECONDS * SR)]
        rms = float(np.sqrt(np.mean(seg * seg)))
        if len(seg) < SFX_MIN_SECONDS * SR:
            out = Effect("too_short")
        elif rms <= 0 or 20 * math.log10(rms) < QUIET_DBFS:
            out = Effect("too_quiet")
        else:
            out = Effect(None, (seg * (PEAK / float(np.max(np.abs(seg))))).astype(np.float32))
    log("info", "stories.effect_check", problem=out.problem, seconds=out.seconds, inSeconds=round(len(x) / SR, 2))
    return out


# --- files --------------------------------------------------------------------------------------------------------


def wav_bytes(samples: np.ndarray) -> bytes:
    """48 kHz mono 16-bit WAV."""
    pcm = np.clip(np.rint(np.asarray(samples, dtype=np.float64) * 32767), -32768, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return buf.getvalue()


def read_wav(data: bytes) -> np.ndarray:
    """A 16-bit mono WAV's samples as float32 (the band files this check writes)."""
    with wave.open(io.BytesIO(data), "rb") as w:
        if w.getsampwidth() != 2 or w.getnchannels() != 1:
            raise ValueError("not a 16-bit mono WAV")
        raw = w.readframes(w.getnframes())
    return (np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32767.0).astype(np.float32)


def hint_of(value: Mapping[str, Any]) -> tuple[float, float] | None:
    """``(hintFromRpm, hintToRpm)`` when both are given and from < to, else None."""
    try:
        a, b = float(value.get("hintFromRpm")), float(value.get("hintToRpm"))  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return (a, b) if 0 <= a < b <= 20000 else None


def band_rows(bands: Sequence[Band], keys: Sequence[str]) -> list[dict[str, Any]]:
    return [{"rpm": int(b.rpm), "key": k, "seconds": b.seconds} for b, k in zip(bands, keys, strict=True)]

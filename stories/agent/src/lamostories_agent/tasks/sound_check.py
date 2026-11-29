"""**Check an own engine sound** (task ``engine_sound_check``, §45.55): no AI, no model, no usage, never refused when
the AI is off. It reads the owner's upload from the media bucket, for a video keeps only its sound (the first audio
stream as AAC in m4a, ``engine-sounds/{soundId}/sound.m4a``; it never deletes the upload: the API does that once it
moved the item to the sound track, so a failed run leaves the video for Check again), runs ``engine_check`` on at
most the first 180 s, writes each steady loop as ``engine-sounds/{soundId}/band-{k}.wav`` (old loops of an earlier
check are deleted) and ends the task ``done`` with ``{bands, rpmMin, rpmMax, single}`` or ``{problem}`` (plus ``audioKey``,
``audioContentType`` and ``audioBytes`` when a video's sound was kept). The API settles the ``ENGSND#`` item from it.

An own sound of kind ``sfx`` (round 3, input ``kind: "sfx"``: a horn, a door) is only extracted the same way, its
silence before and after cut (-50 dBFS), capped at 8 s and made peak 0.9 as ``engine-sounds/{soundId}/sfx.wav``:
``{sfxKey, seconds}`` or ``{problem}`` (``too_short``, ``too_quiet``, ``no_audio``, ``unreadable``).

Input: ``{soundId, key, contentType, like, kind?, hintFromRpm?, hintToRpm?}``.
"""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any

import numpy as np

from lamostories_agent import engine_check, keys

from .common import Superseded, TaskFailed, in_workspace, log
from .work import Outcome, TaskEnv

BAD_INPUT = "That file could not be read. Try another one."
VIDEO_EXT = (".mp4", ".mov", ".m4v", ".webm", ".mkv")
AUDIO_TYPE = "audio/mp4"
TIME_LIMIT_S = 600  # each ffmpeg run; the API's overdue limit is 15 minutes


class Unreadable(Exception):
    """ffmpeg or the bucket could not give the sound (the result is ``problem: unreadable``)."""


def engine_sound_check(env: TaskEnv) -> Outcome:
    inp = env.input
    sid = str(inp.get("soundId") or "")
    key = str(inp.get("key") or "")
    sounds = f"{keys.ws_prefix(env.user_id, env.workspace_id)}engine-sounds/"
    if (
        not keys.SAFE_ID.match(sid)
        or not in_workspace(key, env.user_id, env.workspace_id)
        or not key.startswith(sounds)
    ):
        log("warning", "stories.engine_check_bad_input", task=env.ctx.task_id)
        raise TaskFailed(BAD_INPUT)
    content_type = str(inp.get("contentType") or "").lower()
    # the type decides (audio/webm is a sound); the file ending only when the type is missing
    video = content_type.startswith("video/") if content_type else key.lower().endswith(VIDEO_EXT)
    work = env.svc.work_dir / f"engine-check-{env.ctx.task_id or sid}"
    work.mkdir(parents=True, exist_ok=True)
    try:
        return Outcome(result=_check(env, sid, key, video, work), model=None)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _check(env: TaskEnv, sid: str, key: str, video: bool, work: Path) -> dict[str, Any]:
    s3, bucket = env.svc.s3, env.svc.bucket
    upload = work / "upload"
    result: dict[str, Any] = {}
    try:
        s3.download_file(bucket, key, str(upload))  # streamed to disk: a video may be 500 MB
    except Exception as e:
        log("warning", "stories.engine_check_unread", task=env.ctx.task_id, error=type(e).__name__)
        return {"problem": "unreadable"}
    source = upload
    if video:
        streams = _audio_streams(env, upload)
        if streams is None:
            return {"problem": "unreadable"}
        if not streams:
            return {"problem": "no_audio"}  # the API deletes the video once it settles this
        sound = work / "sound.m4a"
        try:
            _run(env.svc.ffmpeg, "-v", "error", "-y", "-i", str(upload), "-map", "0:a:0", "-vn", "-sn", "-dn",
                 "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", str(sound))  # fmt: skip
        except Unreadable:
            return {"problem": "unreadable"}
        audio_key = keys.engine_audio_key(env.user_id, env.workspace_id, sid)
        _alive(env)
        _put_file(env, sound, audio_key, AUDIO_TYPE)
        upload.unlink(missing_ok=True)
        result.update(audioKey=audio_key, audioContentType=AUDIO_TYPE, audioBytes=sound.stat().st_size)
        source = sound
    try:
        samples = _decode(env, source, work / "sound.f32")
    except Unreadable:
        return {**result, "problem": "unreadable"}
    if str(env.input.get("kind") or "") == "sfx":
        return _effect(env, sid, samples, result)
    like = str(env.input.get("like") or "")
    check = engine_check.analyse(samples, like, engine_check.hint_of(env.input))
    written: list[str] = []
    if check.problem is None:
        for k, band in enumerate(check.bands):
            _alive(env)  # before every write: a deleted sound or a newer run gives this one up
            band_key = keys.engine_band_key(env.user_id, env.workspace_id, sid, k)
            s3.put_object(
                Bucket=bucket, Key=band_key, Body=engine_check.wav_bytes(band.samples), ContentType="audio/wav"
            )
            written.append(band_key)
    stale = [
        keys.engine_band_key(env.user_id, env.workspace_id, sid, k) for k in range(len(written), engine_check.MAX_BANDS)
    ]
    _alive(env)
    _delete(env, stale)
    if check.problem is not None:
        return {**result, "problem": check.problem}
    return {
        **result,
        "bands": engine_check.band_rows(check.bands, written),
        "rpmMin": check.rpm_min,
        "rpmMax": check.rpm_max,
        "single": len(check.bands) == 1,
    }


def _effect(env: TaskEnv, sid: str, samples: np.ndarray, result: dict[str, Any]) -> dict[str, Any]:
    """An own sound of kind ``sfx`` (round 3): trimmed, at most 8 s, peak 0.9, as ``engine-sounds/{soundId}/sfx.wav``
    (``{sfxKey, seconds}``), or ``{problem}``."""
    clip = engine_check.effect_clip(samples)
    if clip.problem is not None or clip.samples is None:
        return {**result, "problem": clip.problem or "unreadable"}
    key = keys.engine_sfx_key(env.user_id, env.workspace_id, sid)
    _alive(env)
    env.svc.s3.put_object(
        Bucket=env.svc.bucket, Key=key, Body=engine_check.wav_bytes(clip.samples), ContentType="audio/wav"
    )
    return {**result, "sfxKey": key, "seconds": clip.seconds}


def _alive(env: TaskEnv) -> None:
    """Nothing more is written once a newer run took the task over (or the API failed it)."""
    if env.fence.lost.is_set():
        raise Superseded(env.fence.sk)


def _run(*argv: str) -> subprocess.CompletedProcess[bytes]:
    try:
        done = subprocess.run(argv, capture_output=True, timeout=TIME_LIMIT_S, check=False)
    except (OSError, subprocess.TimeoutExpired) as e:
        raise Unreadable(type(e).__name__) from e
    if done.returncode != 0:
        log("warning", "stories.engine_check_ffmpeg", tool=Path(argv[0]).name, code=done.returncode,
            detail=done.stderr.decode("utf-8", "replace")[-400:])  # fmt: skip
        raise Unreadable(str(done.returncode))
    return done


def _audio_streams(env: TaskEnv, path: Path) -> list[str] | None:
    """The file's audio streams (None when ffprobe cannot read it at all)."""
    try:
        done = _run(env.svc.ffprobe, "-v", "error", "-select_streams", "a", "-show_entries", "stream=index",
                    "-of", "csv=p=0", str(path))  # fmt: skip
    except Unreadable:
        return None
    return [line for line in done.stdout.decode("utf-8", "replace").split() if line.strip()]


def _decode(env: TaskEnv, path: Path, raw: Path) -> np.ndarray:
    """At most the first 180 s of the first audio stream, mono float32 at 48 kHz."""
    _run(env.svc.ffmpeg, "-v", "error", "-y", "-t", str(int(engine_check.MAX_SECONDS)), "-i", str(path),
         "-map", "0:a:0", "-vn", "-f", "f32le", "-ac", "1", "-ar", str(engine_check.SR), str(raw))  # fmt: skip
    return np.fromfile(raw, dtype="<f4")


def _put_file(env: TaskEnv, path: Path, key: str, content_type: str) -> None:
    s3, bucket = env.svc.s3, env.svc.bucket
    upload_file = getattr(s3, "upload_file", None)
    if callable(upload_file):  # boto streams it in parts
        upload_file(str(path), bucket, key, ExtraArgs={"ContentType": content_type})
    else:
        s3.put_object(Bucket=bucket, Key=key, Body=path.read_bytes(), ContentType=content_type)


def _delete(env: TaskEnv, found: list[str]) -> None:
    """Deletes these keys of the bucket (a missing one is fine); a failure is only logged (the API deletes the
    sound's whole folder and its upload when the owner deletes the sound)."""
    if not found:
        return
    s3, bucket = env.svc.s3, env.svc.bucket
    try:
        many = getattr(s3, "delete_objects", None)
        if callable(many):
            many(Bucket=bucket, Delete={"Objects": [{"Key": k} for k in found], "Quiet": True})
        else:
            for k in found:
                s3.delete_object(Bucket=bucket, Key=k)
    except Exception as e:
        log("warning", "stories.engine_check_delete_failed", count=len(found), error=type(e).__name__)

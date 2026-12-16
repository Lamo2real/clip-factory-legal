"""Make more like a hit (docs/CONTRACTS.md §77, ADR-142): the follow-up job the API makes for a clip that went viral
studies the hit, picks one new moment like it from the same video (or re-edits the hit's own moment) and writes one
clip for Review that says which hit it follows. Offline, fakes only (the whole pipeline with test_pipeline's World)."""

from __future__ import annotations

import asyncio
import hashlib
import json
from pathlib import Path
from typing import Any

import pytest

from clipfactory_agent import editstyle, loudness
from clipfactory_agent import picture as picture_mod
from clipfactory_agent import pipeline as pipeline_mod
from clipfactory_agent.captions import FIELDS
from clipfactory_agent.checklist import Candidate
from clipfactory_agent.followup import (
    CANT_FOLLOW,
    FOLLOW_UP_GONE,
    FOLLOW_UP_MIN_SCORE,
    SECTION_MAX_CHARS,
    STUDY_WAIT_SECONDS,
    VIRAL_REFS_MAX,
    FollowUp,
    picked_for_words,
    short_count,
)
from clipfactory_agent.pipeline import HIT_MOMENT, HIT_SAME, HIT_WORDS, JobState, Pipeline, clip_item
from clipfactory_agent.reference import ReferenceRunner
from clipfactory_agent.render import RenderResult
from clipfactory_agent.util import UserFacingError

from .conftest import make_moment
from .test_pipeline import World
from .test_remake import CopyWorld

ORIG = "01HITJOB000000000000000000"  # the job of the clip that went viral
CLIP = "01HITCLIP00000000000000000"  # the clip that went viral
POST = "01HITPOST00000000000000000"
REF = "01HITREF000000000000000000"
KEPT = f"jobs/{ORIG}/source/video.mp4"
HIT_FILE = f"jobs/{ORIG}/clips/{CLIP}/clip.mp4"
LINK = {"type": "link", "url": "https://www.youtube.com/watch?v=abc"}
UPLOAD = {"type": "upload", "key": "uploads/u/video.mp4", "filename": "v.mp4"}
WORDS = [[100 + i * 2, 100.4 + i * 2, f"w{i}"] for i in range(60)]
BLUEPRINT = {
    "v": 1,
    "momentType": "chaos",
    "lengthSec": 30.0,
    "hook": "the plan was simple until this",
    "firstWordSec": 0.4,
    "pickedFor": "Big crash + Loud moment",
    "score": 8,
    "summary": "A heist falls apart",
    "sourceStart": 100.0,
    "sourceEnd": 130.0,
}


def follow_up(**kw: Any) -> dict[str, Any]:
    """``job.followUp`` as the API writes it (§77, 2.4)."""
    out: dict[str, Any] = {
        "clipId": CLIP,
        "jobId": ORIG,
        "postId": POST,
        "platform": "tiktok",
        "check": "early",
        "views": 1_240_000,
        "multiple": 6.2,
        "hours": 24,
        "refId": REF,
        "makeRef": True,
        "blueprint": dict(BLUEPRINT),
        "avoid": [[100.0, 130.0]],
    }
    out.update(kw)
    return {k: v for k, v in out.items() if v is not None}


def fu(**kw: Any) -> FollowUp:
    got = FollowUp.from_job({"jobId": "J", "followUp": follow_up(**kw)}, "u")
    assert got is not None
    return got


# --- reading job.followUp ---------------------------------------------------------------------------------------


def test_from_job_reads_the_follow_up_and_nothing_else_builds_one() -> None:
    assert FollowUp.from_job({"jobId": "J"}, "u") is None
    f = fu()
    assert (f.clip_id, f.job_id, f.post_id, f.platform, f.check) == (CLIP, ORIG, POST, "tiktok", "early")
    assert (f.views, f.multiple, f.hours, f.ref_id, f.make_ref) == (1_240_000, 6.2, 24, REF, True)
    assert f.avoid == ((100.0, 130.0),) and f.blueprint["momentType"] == "chaos" and f.source_key is None
    assert fu(makeRef=False).make_ref is False and fu(refId=None).ref_id is None
    assert fu(views=None, multiple=None).views is None
    # bad spans are dropped and at most 50 are kept
    assert fu(avoid=[[5, 1], "x", [1, 2], [-1, 3], [True, 4]]).avoid == ((1.0, 2.0),)
    assert len(fu(avoid=[[i, i + 1] for i in range(80)]).avoid) == 50
    assert fu(refId="../../evil").ref_id is None  # never part of an S3 key


@pytest.mark.parametrize(
    "bad",
    [
        "not a dict",
        follow_up(clipId="../x"),
        follow_up(jobId=None),
        follow_up(postId=7),
        follow_up(platform="myspace"),
    ],
)
def test_an_unreadable_follow_up_fails_with_plain_words(bad: Any) -> None:
    with pytest.raises(UserFacingError) as e:
        FollowUp.from_job({"jobId": "J", "followUp": bad}, "u")
    assert str(e.value) == CANT_FOLLOW == "Clip Factory couldn't make this one. Make clips from a new video."


def test_short_counts_and_the_picked_for_words() -> None:
    assert [short_count(n) for n in (0, 940, 1000, 48_210, 999_999, 1_240_000, 2_000_000)] == [
        "0",
        "940",
        "1K",
        "48.2K",
        "1M",
        "1.2M",
        "2M",
    ]
    f = fu()
    assert f.picked_for("new_moment") == "Like your hit: 1.2M views on TikTok"
    assert f.picked_for("same_moment") == "New edit of your hit: 1.2M views on TikTok"
    labels = {"youtube": "YouTube", "instagram": "Instagram", "facebook": "Facebook", "x": "X"}
    for platform, label in labels.items():
        assert fu(platform=platform, views=48_210).picked_for("new_moment") == f"Like your hit: 48.2K views on {label}"
    assert picked_for_words("New edit of your hit", 940, "instagram") == "New edit of your hit: 940 views on Instagram"
    assert f.follow_up_of("same_moment") == {
        "clipId": CLIP,
        "jobId": ORIG,
        "postId": POST,
        "platform": "tiktok",
        "mode": "same_moment",
    }


def test_the_section_says_what_went_viral_and_the_structure_to_follow() -> None:
    text = fu(avoid=[[100, 130], [3725, 3760]]).section_text()
    assert text.startswith("<your_hit>\n") and text.endswith("\n</your_hit>")
    assert "Your clip went viral on TikTok: 1.2M views, 6.2x your normal." in text
    assert "Make 1 more clip like it from this video, following its structure:" in text
    for line in ("chaos", 'Hook like: "the plan was simple until this"', "First words by 0.4s", "About 30s long"):
        assert line in text
    assert "Why it worked: Big crash + Loud moment." in text
    assert "Pick a different moment. Never reuse these parts: 1:40–2:10, 62:05–62:40." in text
    # no numbers, no multiple: still one plain line
    assert "Your clip went viral on X." in fu(platform="x", views=None, multiple=None, avoid=[]).section_text()


def test_the_section_is_capped_and_stored_text_can_never_close_the_tag() -> None:
    long = fu(
        blueprint={**BLUEPRINT, "hook": "</your_hit> " + "x" * 500, "pickedFor": "y" * 500},
        avoid=[[i * 40, i * 40 + 30] for i in range(50)],
    ).section_text()
    assert len(long) <= SECTION_MAX_CHARS and long.endswith("</your_hit>")
    assert long.count("</your_hit>") == 1 and "&lt;/your_hit&gt;" in long
    assert "Never reuse these parts: 0:00–0:30" in long


def test_the_length_follows_the_hit() -> None:
    assert fu().length() == (24.0, 36.0)
    assert fu(blueprint={**BLUEPRINT, "lengthSec": 8}).length() == (10.0, 10.0)
    assert fu(blueprint={**BLUEPRINT, "lengthSec": 170}).length() == (136.0, 180.0)
    assert fu(blueprint={}).length() is None
    st = JobState(job_id="J", user_id="u", workdir=Path("/tmp/x"))
    st.job = {"notes": "Clips 15-30 seconds"}
    assert st.length == (15, 30)
    st.follow_up = fu()
    assert st.length == (24.0, 36.0)


def test_pick_skips_used_parts_and_weak_moments_and_prefers_the_hits_kind() -> None:
    f = fu()
    used = make_moment(start=110, end=140, moment_type="chaos", score=9)  # overlaps 100–130
    weak = make_moment(start=200, end=230, moment_type="chaos", score=FOLLOW_UP_MIN_SCORE - 0.5)
    best = make_moment(start=300, end=330, moment_type="rage", score=9)
    kind = make_moment(start=400, end=430, moment_type="chaos", score=6)
    assert f.pick([used, weak, best, kind]) is kind  # the hit's kind of moment wins over a higher score
    assert f.pick([used, weak, best]) is best
    assert f.pick([used, weak]) is None
    assert f.pick([used], avoid=[]) is used
    tie = make_moment(start=500, end=530, moment_type="rage", score=9)
    assert f.pick([best, tie]) is best  # a tie keeps the finder's order
    assert f.pick([make_moment(start=130, end=160, score=7)]) is not None  # touching is not overlapping


def test_same_moment_comes_from_the_hits_clip_item() -> None:
    f = fu()
    clip = {"sourceStart": 101.0, "sourceEnd": 128.5, "momentType": "rage", "hook": "h", "score": 9, "summary": "S"}
    m = f.same_moment(clip)
    assert (m.start, m.end, m.moment_type, m.hook, m.score, m.summary) == (101.0, 128.5, "rage", "h", 9.0, "S")
    assert m.payoff_at == 128.5 and m.peak_at == round((101 + 128.5) / 2, 2) and m.tease is None
    # the item gone: the blueprint says the same facts
    m = f.same_moment(None)
    assert (m.start, m.end, m.moment_type, m.score) == (100.0, 130.0, "chaos", 8.0)
    with pytest.raises(UserFacingError, match="couldn't make this one"):
        fu(blueprint={**BLUEPRINT, "score": None}).same_moment({"sourceStart": 1, "sourceEnd": 20})


def test_the_moments_hash_changes_only_with_a_follow_up(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    pipe = World(tmp_path, monkeypatch).pipeline()
    st = JobState(job_id="J", user_id="u", workdir=tmp_path)
    st.job = {"notes": "n", "clipTarget": {"min": 1, "max": 1}}
    basis = {"notes": "n", "target": [1, 1], "model": pipe.cfg.model_id}
    assert pipe._moments_hash(st) == hashlib.sha256(json.dumps(basis, sort_keys=True).encode()).hexdigest()[:16]
    before = pipe._moments_hash(st)
    st.follow_up = fu()
    with_hit = pipe._moments_hash(st)
    assert with_hit != before
    st.follow_up = fu(avoid=[[1, 2]])
    assert pipe._moments_hash(st) != with_hit


def test_clip_item_says_which_hit_it_follows() -> None:
    st = JobState(job_id="01JOB", user_id="user-1", workdir=Path("/tmp/x"))
    st.captions = {"01CLIP": dict.fromkeys(FIELDS, "x")}
    st.follow_up, st.follow_up_mode = fu(platform="instagram"), "same_moment"
    r = RenderResult(Path("clip.mp4"), Path("cover.jpg"), 27.4, [(100, 127.4)], [], "facecam_top", True)
    m = make_moment(picked_for=st.follow_up.picked_for("same_moment"))
    item = clip_item(st, Candidate(m, r), "01CLIP", 1, "p/", "upload", "")
    assert item["followUpOf"] == {**st.follow_up.follow_up_of("same_moment"), "platform": "instagram"}
    assert item["pickedFor"] == "New edit of your hit: 1.2M views on Instagram"  # never cut short
    assert item["status"] == "review" and "remakeOf" not in item
    st.follow_up = None
    assert "followUpOf" not in clip_item(st, Candidate(make_moment(), r), "01CLIP", 1, "p/", "upload", "")


# --- the follow-up, end to end ----------------------------------------------------------------------------------


class HitWorld(World):
    """A follow-up job, the hit's job's kept files (words, loudness, the clip file, maybe the whole video) and the
    owner's reference rows. ``studied`` is what the reference run does with the hit's reference."""

    def __init__(
        self,
        tmp_path: Path,
        monkeypatch: pytest.MonkeyPatch,
        *,
        source: dict[str, Any],
        kept_video: bool = True,
        kept_words: bool = True,
        hit_file: bool = True,
        **kw: Any,
    ) -> None:
        super().__init__(tmp_path, monkeypatch)
        self.mp = monkeypatch
        self.store.job = {
            "jobId": "J",
            "status": "queued",
            "source": dict(source),
            "clipTarget": {"min": 1, "max": 1},
            "followUpOf": {"clipId": CLIP, "jobId": ORIG, "postId": POST, "platform": "tiktok"},
            "followUp": follow_up(**kw),
        }
        files = self.store.files
        if source.get("type") == "upload":
            files["uploads/u/video.mp4"] = b"mp4"
        if kept_video:
            files[KEPT] = b"the whole video"
        if kept_words:
            files[f"jobs/{ORIG}/source/words.json"] = json.dumps(WORDS).encode()
            files[f"jobs/{ORIG}/source/meta.json"] = json.dumps({"language": "en-GB"}).encode()
            files[f"jobs/{ORIG}/source/loudness.json"] = json.dumps([-40.0] * 600).encode()
        if hit_file:
            files[HIT_FILE] = b"the hit as posted"
        self.original = {k: v for k, v in files.items() if k.startswith(f"jobs/{ORIG}/")}
        self.hit_clip = {
            "jobId": ORIG,
            "clipId": CLIP,
            "userId": "u",
            "sourceStart": 100.0,
            "sourceEnd": 130.0,
            "momentType": "chaos",
            "hook": "the plan was simple until this",
            "score": 8,
            "summary": "A heist falls apart",
            "videoKey": HIT_FILE,
        }
        self.original_clips: list[dict[str, Any]] = [self.hit_clip]
        self.counts = {"video_info": 0, "download_audio": 0, "loudness": 0, "section": 0}
        self.file_cuts: list[tuple[str, float, float]] = []
        self.ffmpeg_inputs: list[str] = []
        self.rendered: list[dict[str, Any]] = []
        self.deleted: list[str] = []
        self.studies: list[tuple[str, str, int]] = []
        self.study_style: dict[str, Any] | None = {"captions": {"size": "large"}, "format": {"layout": "full_frame"}}
        self.study_error: Exception | None = None
        self.study_delay = 0.0
        self.found = [
            make_moment(start=100, end=130, moment_type="chaos", score=9),  # the hit's own part: never again
            make_moment(start=300, end=330, payoff_at=328, peak_at=320, moment_type="rage", score=8),
            make_moment(start=450, end=480, payoff_at=478, peak_at=470, moment_type="chaos", score=7),
        ]
        self.fable.handlers["submit_review"] = lambda kw: {
            **dict.fromkeys(("zero_context", "pays_off", "hook_ok", "follows_rules"), True),
            **dict.fromkeys(("zero_context_note", "pays_off_note", "hook_note"), ""),
            **{"follows_rules_note": "", "new_hook": None, "move_start_by": 0, "move_end_by": 0},
            "verdict": "keep",
        }
        CopyWorld.copy_patches(self)  # type: ignore[arg-type]
        self.ref_patches()

    def ref_patches(self) -> None:
        w, store = self, self.store

        async def find_moments(b: Any, **kw: Any) -> Any:
            w.briefs.append(b)
            w.block_text = kw["skills"].text
            return list(w.found[:2]), list(w.found[2:])

        async def get_ref(user_id: str, ref_id: str) -> dict[str, Any] | None:
            return next((dict(r) for r in store.refs if r.get("refId") == ref_id), None)

        async def put_ref_if_absent(item: dict[str, Any]) -> bool:
            if any(r.get("sk") == item["sk"] for r in store.refs):
                return False
            store.refs.append(dict(item))
            return True

        async def size(key: str) -> int:
            return len(store.files[key])

        async def delete_item(pk: str, sk: str, fence: Any = None) -> None:
            store.refs = [r for r in store.refs if r.get("sk") != sk]

        async def delete_keys(keys: Any) -> None:
            w.deleted.extend(keys)

        self.mp.setattr(pipeline_mod, "find_moments", find_moments)
        for name, fn in (
            ("get_ref", get_ref),
            ("put_ref_if_absent", put_ref_if_absent),
            ("size", size),
            ("delete_item", delete_item),
            ("delete_keys", delete_keys),
        ):
            setattr(store, name, fn)

    async def study(self, user_id: str, ref_id: str, rev: int) -> str:
        self.studies.append((user_id, ref_id, rev))
        if self.study_delay:
            await asyncio.sleep(self.study_delay)
        if self.study_error:
            raise self.study_error
        for r in self.store.refs:
            if r.get("refId") == ref_id and self.study_style is not None:
                r.update(status="ready", style=self.study_style)
        return "ready"

    def pipeline(self) -> Pipeline:
        pipe = super().pipeline()
        pipe.study = self.study
        return pipe


def assert_one_follow_up(w: HitWorld, mode: str = "new_moment") -> dict[str, Any]:
    assert len(w.store.clips) == 1
    clip = w.store.clips[0]
    assert clip["followUpOf"] == {"clipId": CLIP, "jobId": ORIG, "postId": POST, "platform": "tiktok", "mode": mode}
    assert clip["status"] == "review" and "campaignId" not in clip and "remakeOf" not in clip
    want = "New edit of your hit" if mode == "same_moment" else "Like your hit"
    assert clip["pickedFor"] == f"{want}: 1.2M views on TikTok"
    assert w.store.json("moments.json")["followUpMode"] == mode
    # the hit's job is only ever read
    assert {k: v for k, v in w.store.files.items() if k.startswith(f"jobs/{ORIG}/")} == w.original
    return clip


async def test_a_follow_up_picks_a_new_moment_like_the_hit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    w = HitWorld(tmp_path, monkeypatch, source=UPLOAD)
    status, st, steps = await w.run()
    assert status == "ready", {k: (s["status"], s.get("message")) for k, s in steps.items()}
    clip = assert_one_follow_up(w)
    # the hit's kind of moment, never its own part (100–130), and the other good one waits as a spare
    assert (clip["sourceStart"], clip["sourceEnd"], clip["momentType"]) == (450.0, 480.0, "chaos")
    assert steps["select"]["message"] == HIT_MOMENT
    spares = w.store.json("moments.json")["spares"]
    assert [(s["start"], s["end"]) for s in spares] == [(300.0, 330.0)]
    # the hit's words and loudness were reused: nothing transcribed, no loudness measured
    assert steps["transcribe"]["message"] == HIT_WORDS and w.transcriber.runs == 0 and w.counts["loudness"] == 0
    assert w.store.json("words.json") == WORDS and w.store.json("loudness.json") == [-40.0] * 600
    assert w.store.json("meta.json")["language"] == "en-GB"
    # cut from the hit's kept video, aiming for the hit's length
    assert w.file_cuts and all(src == f"https://s3.test/{KEPT}" for src, _, _ in w.file_cuts)
    assert st.follow_up is not None and st.follow_up.source_key == KEPT
    assert w.briefs[0].length == (24.0, 36.0) and w.briefs[0].clip_max == 1
    # the finder was told about the hit, after the skills and the pinned style
    text = w.block_text
    assert text.index("</owner_skills>") < text.index(editstyle.PIN_TITLE) < text.index("<your_hit>")
    assert "Never reuse these parts: 1:40–2:10" in text


async def test_an_upload_follow_up_watches_the_hits_kept_video(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """The picture is read from the hit's kept video: a follow-up never copies it into its own folder."""
    w = HitWorld(tmp_path, monkeypatch, source=UPLOAD)
    seen: list[str] = []
    real_prepare = picture_mod.prepare

    async def prepare(src: str, out: Path, **kw: Any) -> Any:
        seen.append(src)
        return await real_prepare(src, out, **kw)

    monkeypatch.setattr(picture_mod, "prepare", prepare)
    status, _st, steps = await w.run()
    assert status == "ready", {k: (s["status"], s.get("message")) for k, s in steps.items()}
    assert seen == [f"https://s3.test/{KEPT}"]
    assert w.store.json("meta.json")["deep"]["prep"] == {"status": "ok"}


async def test_the_hit_is_studied_as_a_reference_and_its_style_is_pinned(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    w = HitWorld(tmp_path, monkeypatch, source=UPLOAD)
    w.store.refs = [  # the owner's own reference: in every other job's style, but this one follows its hit
        {"refId": "OWN", "sk": "REFVID#OWN", "status": "ready", "createdAt": "2026-12-01T00:00:00Z", "style": {}}
    ]
    status, st, _ = await w.run()
    assert status == "ready"
    assert w.store.files[f"refs/u/{REF}.mp4"] == b"the hit as posted"
    ref = next(r for r in w.store.refs if r["refId"] == REF)
    assert ref["sk"] == f"REFVID#{REF}" and ref["pk"] == "USER#u" and ref["type"] == "refvideo"
    assert ref["origin"] == {"kind": "viral", "clipId": CLIP, "postId": POST, "platform": "tiktok"}
    assert ref["name"] == "Your hit · TikTok" and ref["key"] == f"refs/u/{REF}.mp4"
    assert ref["contentType"] == "video/mp4" and ref["size"] == len(b"the hit as posted") and ref["analyzeRev"] == 1
    assert w.studies == [("u", REF, 1)] and ref["status"] == "ready"
    assert st.render_style is not None and st.render_style.caption_size == 100 and st.render_style.fill
    assert editstyle.PIN_TITLE in st.block.text and editstyle.SECTION_TITLE not in st.block.text
    assert any(r["refId"] == "OWN" for r in w.store.refs) and w.deleted == []


async def test_a_retry_never_makes_the_reference_again(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    w = HitWorld(tmp_path, monkeypatch, source=UPLOAD, makeRef=False)
    status, _st, _ = await w.run()
    assert status == "ready" and w.store.refs == [] and w.studies == []
    assert f"refs/u/{REF}.mp4" not in w.store.files
    assert_one_follow_up(w)


async def test_only_the_newest_three_hits_stay_references(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    w = HitWorld(tmp_path, monkeypatch, source=UPLOAD)
    own = [
        {"refId": f"OWN{i}", "sk": f"REFVID#OWN{i}", "status": "ready", "createdAt": f"2020-01-0{i}", "style": {}}
        for i in range(1, 4)
    ]
    old_hits = [
        {
            "refId": f"HIT{i}",
            "sk": f"REFVID#HIT{i}",
            "status": "ready",
            "createdAt": f"2026-11-0{i}T00:00:00Z",
            "key": f"refs/u/HIT{i}.mp4",
            "thumbKey": f"refs/u/HIT{i}-thumb.jpg",
            "analyzeRev": 1,
            "style": {},
            "origin": {"kind": "viral", "clipId": "C", "postId": "P", "platform": "youtube"},
        }
        for i in range(1, 5)
    ]
    w.store.refs = [*own, *old_hits]
    status, _st, _ = await w.run()
    assert status == "ready"
    left = sorted(r["refId"] for r in w.store.refs)
    assert left == sorted(["OWN1", "OWN2", "OWN3", REF, "HIT4", "HIT3"])  # this hit and the 2 newest others
    assert VIRAL_REFS_MAX == 3 == editstyle.MAX_VIRAL_REFS
    for gone in ("HIT1", "HIT2"):
        for key in (f"{gone}.mp4", f"{gone}-thumb.jpg", f"{gone}-work-1.m4a", f"{gone}-work-1.json"):
            assert f"refs/u/{key}" in w.deleted
    assert not any("OWN" in k or REF in k or "HIT3" in k for k in w.deleted)


@pytest.mark.parametrize("trouble", ["error", "slow", "no_file", "table"])
async def test_studying_the_hit_never_fails_the_job(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, trouble: str
) -> None:
    w = HitWorld(tmp_path, monkeypatch, source=UPLOAD, hit_file=trouble != "no_file")
    if trouble == "no_file":
        w.hit_clip.pop("videoKey")
    if trouble == "error":
        w.study_error = RuntimeError("Bedrock is down")
    if trouble == "slow":
        assert STUDY_WAIT_SECONDS == 300
        monkeypatch.setattr(pipeline_mod, "STUDY_WAIT_SECONDS", 0.05)
        w.study_delay = 0.5
    if trouble == "table":

        async def broken(user_id: str, ref_id: str) -> Any:
            raise RuntimeError("table is down")

        w.store.get_ref = broken  # type: ignore[method-assign]
    status, st, _ = await w.run()
    assert status == "ready"
    assert_one_follow_up(w)
    assert st.render_style is None and editstyle.PIN_TITLE not in st.block.text
    assert "<your_hit>" in st.block.text  # the blueprint still steers the job
    if trouble == "no_file":
        assert w.store.refs == [] and w.studies == []
    if trouble == "slow":
        # The job stopped waiting, not the look: it still finishes, so the hit shapes later edits.
        hit = next(r for r in w.store.refs if r["refId"] == REF)
        assert hit["status"] == "analyzing"
        await asyncio.sleep(0.8)
        assert hit["status"] == "ready" and hit["style"] == w.study_style


async def test_a_slow_look_outlives_the_wait_in_the_reference_runner() -> None:
    """The runner's ``study`` (what server.py hands the pipeline) keeps going when its waiter times out."""
    done: list[str] = []

    async def look(user_id: str, ref_id: str, rev: int) -> str:
        await asyncio.sleep(0.2)
        done.append(ref_id)
        return "ready"

    runner = ReferenceRunner(look)
    with pytest.raises(TimeoutError):
        await asyncio.wait_for(runner.study("u", "R1", 1), 0.01)
    assert runner.busy
    await asyncio.sleep(0.4)
    assert done == ["R1"] and not runner.busy
    assert await runner.study("u", "R2", 1) == "ready"


async def test_no_good_new_moment_means_a_new_edit_of_the_hit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    w = HitWorld(tmp_path, monkeypatch, source=UPLOAD)
    w.found = [
        make_moment(start=100, end=130, moment_type="chaos", score=9),  # the hit's own part
        make_moment(start=300, end=330, payoff_at=328, peak_at=320, score=4),  # too weak
    ]
    status, _st, steps = await w.run()
    assert status == "ready", {k: (s["status"], s.get("message")) for k, s in steps.items()}
    clip = assert_one_follow_up(w, "same_moment")
    assert (clip["sourceStart"], clip["sourceEnd"], clip["score"]) == (100.0, 130.0, 8)
    assert clip["hook"] == "the plan was simple until this" and steps["select"]["message"] == HIT_SAME
    assert w.store.json("moments.json")["spares"] == []


async def test_saved_picks_keep_their_mode(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    w = HitWorld(tmp_path, monkeypatch, source=UPLOAD)
    w.found = [make_moment(start=100, end=130, score=9)]
    status, _st, _ = await w.run()
    assert status == "ready" and w.store.json("moments.json")["followUpMode"] == "same_moment"
    w.store.job["pickUp"] = True
    w.store.clips.clear()
    w.found = [make_moment(start=300, end=330, payoff_at=328, peak_at=320, score=9)]  # never asked: picks reused
    status, st, _ = await w.run()
    assert status == "ready" and st.moments_reused and st.follow_up_mode == "same_moment"
    assert w.store.clips[-1]["followUpOf"]["mode"] == "same_moment"


async def test_a_link_with_no_kept_video_is_fetched_again(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    w = HitWorld(tmp_path, monkeypatch, source=LINK, kept_video=False)
    status, st, _ = await w.run()
    assert status == "ready"
    assert st.follow_up is not None and st.follow_up.source_key is None
    assert w.counts["section"] == 1 and w.file_cuts == [] and w.transcriber.runs == 0
    assert_one_follow_up(w)


async def test_a_link_with_a_kept_video_cuts_from_it(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    w = HitWorld(tmp_path, monkeypatch, source=LINK)
    status, st, _ = await w.run()
    assert status == "ready" and st.from_file and st.video_key == KEPT
    assert w.counts["section"] == 0 and w.file_cuts


async def test_an_upload_that_is_gone_says_so(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    w = HitWorld(tmp_path, monkeypatch, source=UPLOAD, kept_video=False)
    status, _st, steps = await w.run()
    assert status == "failed" and steps["resolve"]["message"] == FOLLOW_UP_GONE
    assert FOLLOW_UP_GONE == "This video is gone from Clip Factory. Add a new video to make more like it."
    assert w.store.clips == []


async def test_words_gone_means_transcribing_as_any_job(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    w = HitWorld(tmp_path, monkeypatch, source=UPLOAD, kept_words=False)
    status, _st, steps = await w.run()
    assert status == "ready" and w.transcriber.runs == 1 and w.counts["loudness"] == 1
    assert steps["transcribe"]["message"] != HIT_WORDS
    assert_one_follow_up(w)


async def test_a_job_without_a_follow_up_runs_as_before(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    w = World(tmp_path, monkeypatch)
    measured: list[int] = []
    real = loudness.measure

    async def counted(*a: Any, **kw: Any) -> Any:
        measured.append(1)
        return await real(*a, **kw)

    monkeypatch.setattr(loudness, "measure", counted)
    status, st, _ = await w.run()
    assert status == "ready" and st.follow_up is None and measured == [1]
    assert all("followUpOf" not in c for c in w.store.clips) and "<your_hit>" not in st.block.text
    assert "followUpMode" not in w.store.json("moments.json")

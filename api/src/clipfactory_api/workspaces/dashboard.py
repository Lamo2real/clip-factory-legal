"""The Clips Funded dashboard (docs/CONTRACTS.md §45.16.3): counts, Needs you, what is being made, the accounts,
the numbers and recent activity, all from this workspace's partition.

``SOCIAL#`` and ``PUBJOB#`` items are builder B's and are only read here. The accounts are the public ones the Social
accounts page shows (``social.accounts_shown``, settled the same way, §45.35 D11), so a key change or Clip Factory
connecting the same account later shows here too. A post that stopped on an account problem (its sentence sends the
owner to Social accounts) has its Fix it open that platform's page on Social accounts while the problem is there;
once that account is connected again, nothing is left to fix there, so the line says to tap Try again on the post and
Fix it opens the video's Review page, where that Try again is. A TikTok post the owner's Mac stopped (§47.10:
``publishingStatus`` ``mac``, ``macState`` ``stopped``) is in Needs you too, with its stored reason,
``publishingStatus: "mac"`` and its ``mac`` (so the web's Try again asks the Mac again). A platform the owner skipped
(``SocialAccount.skipped``, ``skips``) is left out of the accounts and of Needs you (its own line and a stopped post
there, the Mac's too): it shows only on Social accounts and in the setup.

§96 (package 17): rows that share one fix (the same platform's page on Social accounts: an account that needs
connecting again and the posts it stopped) are one row, with ``waiting`` (how many posts wait on it, a new field); a
design job (``VDESIGN#``, §45.51/§66) that is ready and not saved, or that stopped by itself, is a row too, with
``draftId`` and ``draftKind`` (new fields). A designing job, a saved one and one the owner cancelled are not.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import timedelta
from typing import Any, Final

from ..clock import iso, parse
from ..tiktok_self import computer_of, helper_words
from . import activity, sentences, shapes, skips
from . import types as ws
from . import vehicle_drafts as drafts_rules
from .publish import MAC_STATUS, public_mac

PLATFORM_NAMES: Final = {
    "youtube": "YouTube",
    "tiktok": "TikTok",
    "instagram": "Instagram",
    "facebook": "Facebook",
    "x": "X",
}
METRICS: Final = ("views", "likes", "comments", "shares")
NUMBERS_FOR = timedelta(days=7)
ACTIVITY_SHOWN = 10
CHECK_FACTS = "Check the facts in this video before you approve it."
MAC_STOPPED = "Your Mac stopped posting it to TikTok. Open the story and tap Try again."
SOCIAL_ACCOUNTS: Final = skips.SOCIAL_ACCOUNTS  # Clips Funded › Social accounts
DRAFT_PICK = "Ready. Open it and pick one."
DRAFT_CHECK = "Ready. Open it and save it."
DRAFT_NAMES: Final = {"person": "New character", "car": "New vehicle"}
# The owner stopped it (Cancel) or deleted it: nothing waits on them.
OWNER_STOPPED: Final = frozenset({drafts_rules.CANCELLED, drafts_rules.DELETED})


def _post_href(job: Mapping[str, Any], story_id: str, account_fixed: bool = False) -> str:
    """Fix it: the platform's page on Social accounts when the post stopped on an account problem (needs connecting
    again, not connected, keys changed, Clip Factory's own account: its sentence names that page) that is still there,
    else the video's Review page (its Try again; also once that account is connected again)."""
    if sentences.CONNECTIONS in str(job.get("error") or "") and not account_fixed:
        return skips.social_href(str(job.get("platform") or "") or None)
    return f"/stories/review/{story_id}" if story_id else "/stories"


def _skipped(socials: Sequence[Mapping[str, Any]]) -> frozenset[str]:
    return frozenset(str(a.get("platform")) for a in socials if a.get("skipped") is True)


def _post_sentence(job: Mapping[str, Any], title: str = "", account_fixed: bool = False) -> str:
    error = str(job.get("error") or "").strip()
    if error and account_fixed and sentences.CONNECTIONS in error:
        name = PLATFORM_NAMES.get(str(job.get("platform")), "The account")
        on = f"“{title}”" if title else "the video"
        return f"{name} is connected now. Tap Try again on {on}."
    if error:
        return error
    name = PLATFORM_NAMES.get(str(job.get("platform")), "the platform")
    return f"Posting to {name} stopped. Open the story and tap Try again."


def _mac_sentence(job: Mapping[str, Any]) -> str:
    """Why the Mac stopped (its stored reason, the row's "Didn't work: …"), else a plain Try again. "PC" when the
    computer that had the post is a Windows one."""
    reason = str(job.get("macReason") or "").strip()
    return helper_words(reason or MAC_STOPPED, computer_of(job.get("macDevice")))


def _account_sentence(account: Mapping[str, Any]) -> str | None:
    name = PLATFORM_NAMES.get(str(account.get("platform")), "an account")
    if account.get("connectionStatus") == "needs_reconnect":
        if str(account.get("accountName") or "").strip():  # "this {Platform} account ({name})" (round 5 E13)
            who = sentences.this_account(str(account.get("platform")), str(account["accountName"]), start=True)
            return f"{who} needs connecting again. Open Social accounts and tap Connect again."
        return f"Clips Funded's {name} needs connecting again. Open Social accounts and tap Connect again."
    warning = account.get("warning")
    if account.get("reason") == "clips_unknown":
        return None  # nothing to do now: the first post shows the account to check (§45.34)
    if isinstance(warning, str) and warning.strip():
        return warning.strip()
    return None


def _is_social(href: str) -> bool:
    return href == SOCIAL_ACCOUNTS or href.startswith(SOCIAL_ACCOUNTS + "/")


def _waiting_words(n: int) -> str:
    return "1 post waits for it." if n == 1 else f"{n} posts wait for it."


def group_fixes(rows: Sequence[dict[str, Any]]) -> list[dict[str, Any]]:
    """Rows that share one fix (the same platform's page on Social accounts) become one row, in the first one's place:
    the account's own row when there is one (its sentence names the account), else the newest post's. A grouped row
    says how many posts wait on it (``waiting``) and keeps Try again (``publishingJobId``) only when one post waits:
    with more, the account is fixed first and each post then shows on its own. A row alone is left as it was."""
    groups: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        if _is_social(str(row.get("href") or "")):
            groups.setdefault(str(row["href"]), []).append(row)
    out: list[dict[str, Any]] = []
    done: set[str] = set()
    for row in rows:
        href = str(row.get("href") or "")
        group = groups.get(href)
        if not group or len(group) == 1:
            out.append(row)
            continue
        if href in done:
            continue
        done.add(href)
        posts = [r for r in group if r.get("publishingJobId")]
        lead = next((r for r in group if not r.get("publishingJobId")), group[0])
        merged = dict(lead)
        merged.update(
            {"publishingJobId": posts[0]["publishingJobId"] if len(posts) == 1 else None, "waiting": len(posts)}
        )
        if not lead.get("publishingJobId"):
            merged["sentence"] = f"{lead['sentence']} {_waiting_words(len(posts))}" if posts else lead["sentence"]
        else:  # posts only: the platform is the subject, not one video
            name = PLATFORM_NAMES.get(str(lead.get("platform")), "")
            merged.update(
                {"storyId": None, "title": name, "sentence": f"{lead['sentence']} {_waiting_words(len(posts))}"}
            )
        out.append(merged)
    return out


def _draft_href(draft: Mapping[str, Any]) -> str:
    """A redesign opens its character's own page with the job (``?draft=``), a new design its draft page (§66 J12)."""
    draft_id = str(draft.get("draftId") or "")
    character_id = str(draft.get("characterId") or "")
    if character_id:
        where = "characters" if drafts_rules.kind_of(draft) == "person" else "vehicles"
        return f"/stories/{where}/{character_id}?draft={draft_id}"
    return f"/stories/vehicles/draft/{draft_id}"


def draft_rows(drafts: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Design jobs that wait on the owner (newest first): ready and not saved (pick one, or check and save the one),
    one the server could not save (its reason), and one that stopped by itself (its message, Try again on its page).
    A designing job, a saved one and one the owner cancelled or deleted are left out."""
    out: list[dict[str, Any]] = []
    ordered = sorted(drafts, key=lambda d: (str(d.get("createdAt") or ""), str(d.get("draftId") or "")), reverse=True)
    for draft in ordered:
        status = draft.get("status")
        options = [o for o in draft.get("options") or [] if isinstance(o, Mapping)]
        problem = str(draft.get("saveProblem") or "").strip()
        message = str(draft.get("message") or "").strip()
        if status == "ready":
            if draft.get("savedCharacterId") or not options:
                continue
            sentence = problem or (DRAFT_PICK if len(options) > 1 else DRAFT_CHECK)
        elif status == "failed":
            if message in OWNER_STOPPED:
                continue
            sentence = message or drafts_rules.STOPPED
        else:
            continue
        kind = drafts_rules.kind_of(draft)
        out.append(
            {
                "publishingJobId": None,
                "storyId": None,
                "title": str(draft.get("name") or "").strip() or DRAFT_NAMES[kind],
                "platform": None,
                "sentence": sentence,
                "href": _draft_href(draft),
                "draftId": str(draft.get("draftId") or "") or None,
                "draftKind": kind,
            }
        )
    return out


def needs_you(
    stories: Sequence[Mapping[str, Any]],
    pubjobs: Sequence[Mapping[str, Any]],
    socials: Sequence[Mapping[str, Any]],
    drafts: Sequence[Mapping[str, Any]] = (),
) -> list[dict[str, Any]]:
    titles = {str(s.get("storyId")): str(s.get("title") or "") for s in stories}
    skipped = _skipped(socials)
    connected = {str(a.get("platform")) for a in socials if a.get("connectionStatus") == "connected"}
    out: list[dict[str, Any]] = []
    latest_posted: dict[tuple[str, str], str] = {}
    for job in pubjobs:
        if job.get("publishingStatus") == "posted":
            key = (str(job.get("contentId")), str(job.get("platform")))
            latest_posted[key] = max(latest_posted.get(key, ""), str(job.get("createdAt") or ""))
    for job in sorted(pubjobs, key=lambda j: str(j.get("createdAt") or ""), reverse=True):
        mac = job.get("publishingStatus") == MAC_STATUS and job.get("macState") == "stopped"
        if job.get("publishingStatus") not in {"needs_attention", "failed"} and not mac:
            continue
        if str(job.get("platform")) in skipped:
            continue  # a skipped platform shows only on Social accounts and in the setup
        key = (str(job.get("contentId")), str(job.get("platform")))
        if latest_posted.get(key, "") > str(job.get("createdAt") or ""):
            continue
        story_id = str(job.get("contentId") or "")
        fixed = str(job.get("platform")) in connected
        item: dict[str, Any] = {
            "publishingJobId": str(job.get("publishingJobId") or "") or None,
            "storyId": story_id or None,
            "title": titles.get(story_id, ""),
            "platform": job.get("platform") if job.get("platform") in ws.PLATFORMS else None,
            "sentence": _mac_sentence(job) if mac else _post_sentence(job, titles.get(story_id, ""), fixed),
            "href": f"/stories/review/{story_id}" if mac and story_id else _post_href(job, story_id, fixed),
        }
        if mac:
            item["publishingStatus"] = MAC_STATUS
            item["mac"] = public_mac(job)
        out.append(item)
    for account in sorted(
        socials, key=lambda a: ws.PLATFORMS.index(a["platform"]) if a.get("platform") in ws.PLATFORMS else 9
    ):
        if str(account.get("platform")) in skipped:
            continue
        sentence = _account_sentence(account)
        if sentence:
            out.append(
                {
                    "publishingJobId": None,
                    "storyId": None,
                    "title": str(account.get("accountName") or PLATFORM_NAMES.get(str(account.get("platform")), "")),
                    "platform": account.get("platform") if account.get("platform") in ws.PLATFORMS else None,
                    "sentence": sentence,
                    "href": skips.social_href(str(account.get("platform") or "") or None),
                }
            )
    out = group_fixes(out)
    for story in stories:
        if story.get("status") == "needs_check":
            out.append(
                {
                    "publishingJobId": None,
                    "storyId": str(story["storyId"]),
                    "title": str(story.get("title") or ""),
                    "platform": None,
                    "sentence": CHECK_FACTS,
                    "href": f"/stories/review/{story['storyId']}",
                }
            )
    out.extend(draft_rows(drafts))
    return out


def _producing(stories: Sequence[Mapping[str, Any]], jobs: Mapping[str, Mapping[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for story in stories:
        if story.get("status") != "producing":
            continue
        job = jobs.get(str(story.get("currentJobId") or "")) or {}
        steps = [s for s in job.get("steps") or [] if isinstance(s, Mapping)]
        running = next((s for s in steps if s.get("status") == "running"), None)
        pending = next((s for s in steps if s.get("status") == "pending"), None)
        step = (running or pending or {}).get("key") or "storyboard"
        out.append(
            {
                "storyId": str(story["storyId"]),
                "title": str(story.get("title") or ""),
                "step": step if step in shapes.STEP_ORDER else "storyboard",
                "progress": shapes.progress(steps),
            }
        )
    return out


def _accounts(socials: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Every platform's account, in order, except the ones the owner skipped (the tile counts "N of M" over these)."""
    by_platform = {str(a.get("platform")): a for a in socials}
    skipped = _skipped(socials)
    out = []
    for platform in ws.PLATFORMS:
        if platform in skipped:
            continue
        account = by_platform.get(platform) or {}
        out.append(
            {
                "platform": platform,
                "status": str(account.get("connectionStatus") or "not_connected"),
                "accountName": account.get("accountName") or None,
            }
        )
    return out


def _count(value: Any) -> int:
    return int(value) if isinstance(value, int | float) and not isinstance(value, bool) and value > 0 else 0


def _performance(pubjobs: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    totals = dict.fromkeys(METRICS, 0)
    posts = 0
    checked: list[str] = []
    posted_at: list[str] = []
    for job in pubjobs:
        if job.get("publishingStatus") == "posted":
            posts += 1
            if isinstance(job.get("postedAt"), str):
                posted_at.append(job["postedAt"])
        metrics = job.get("metrics")
        if isinstance(metrics, Mapping):
            for key in METRICS:
                totals[key] += _count(metrics.get(key))
            if isinstance(metrics.get("checkedAt"), str):
                checked.append(metrics["checkedAt"])
    last = parse(max(posted_at)) if posted_at else None
    return {
        **totals,
        "posts": posts,
        "checkedAt": max(checked) if checked else None,
        "lastAt": iso(last + NUMBERS_FOR) if last else None,
    }


def build(
    stories: Sequence[Mapping[str, Any]],
    jobs: Mapping[str, Mapping[str, Any]],
    pubjobs: Sequence[Mapping[str, Any]],
    socials: Sequence[Mapping[str, Any]],
    activity_items: Sequence[Mapping[str, Any]],
    *,
    drafts: Sequence[Mapping[str, Any]] = (),
) -> dict[str, Any]:
    you = needs_you(stories, pubjobs, socials, drafts)
    counts = {
        "made": sum(1 for s in stories if s.get("videoKey")),
        "review": sum(1 for s in stories if s.get("status") == "review"),
        "published": sum(1 for s in stories if s.get("status") == "published"),
        "producing": sum(1 for s in stories if s.get("status") == "producing"),
        "needsCheck": sum(1 for s in stories if s.get("status") == "needs_check"),
        "needsYou": len(you),
    }
    return {
        "counts": counts,
        "needsYou": you,
        "producing": _producing(stories, jobs),
        "accounts": _accounts(socials),
        "performance": _performance(pubjobs),
        "activity": [activity.public(a) for a in activity_items[:ACTIVITY_SHOWN]],
    }

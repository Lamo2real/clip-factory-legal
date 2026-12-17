"""A person connects and posts without the owner (docs/CONTRACTS.md §110): their own gates, their Mac's TikTok, the
reset day, and the owner's three review words."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from clipfactory_api import db, reviews, tenant, tiktok_account
from clipfactory_api.app import App
from clipfactory_api.errors import ApiError
from clipfactory_api.oauth import setup
from conftest import NOW, USER, Call
from test_tenant import MEMBER, people  # noqa: F401  (the fixture)


def _gate(entry: dict, key: str) -> str:
    return next(g["state"] for g in entry["gates"] if g["key"] == key)


def test_a_members_youtube_gate_follows_the_owners_published_app(people: db.Store) -> None:  # noqa: F811
    setup.put_account(people, MEMBER, "youtube", "connected", now=NOW)
    before = next(s for s in setup.all_setups(people, MEMBER, NOW) if s["platform"] == "youtube")
    assert (before["ready"], _gate(before, "published_app")) == (False, "action")
    setup.record(people, USER, "youtube", NOW, add_steps=["key-publish"])  # the owner ticks it once
    after = next(s for s in setup.all_setups(people, MEMBER, NOW) if s["platform"] == "youtube")
    assert (after["ready"], _gate(after, "published_app")) == (True, "ok")


def test_the_owners_own_gates_still_read_their_own_ticks(people: db.Store) -> None:  # noqa: F811
    setup.put_account(people, USER, "youtube", "connected", now=NOW)
    mine = next(s for s in setup.all_setups(people, USER, NOW) if s["platform"] == "youtube")
    assert mine["ready"] is False
    setup.record(people, USER, "youtube", NOW, add_steps=["key-publish"])
    mine = next(s for s in setup.all_setups(people, USER, NOW) if s["platform"] == "youtube")
    assert mine["ready"] is True


def test_the_reset_day_is_the_first_of_next_month() -> None:
    assert tenant.next_reset(datetime(2026, 12, 17, tzinfo=UTC)) == "2027-01-01"
    assert tenant.reset_words(datetime(2026, 12, 17, tzinfo=UTC)) == "1 Jan"
    assert tenant.next_reset(datetime(2026, 3, 31, tzinfo=UTC)) == "2026-04-01"


def test_the_job_limit_sentence_says_when_it_comes_back_and_never_asks_the_owner(people: db.Store) -> None:  # noqa: F811
    who = tenant.resolve(people, MEMBER, NOW)
    for _ in range(2):
        tenant.charge_job(people, who, NOW)
    with pytest.raises(ApiError) as e:
        tenant.charge_job(people, who, NOW)
    assert "owner" not in e.value.message.lower()
    assert "jobs for this month" in e.value.message
    assert e.value.extra["resetsAt"].endswith("-01")


def test_a_members_mac_tiktok_connects_and_switches_the_mac_on(people: db.Store) -> None:  # noqa: F811
    done = tiktok_account.register(people, MEMBER, "kid.clips", NOW)
    assert done == {"handle": "@kid.clips"}
    account = setup.account_item(people, MEMBER, "tiktok") or {}
    assert (account["status"], account["source"], account["handle"]) == ("connected", "mac", "@kid.clips")
    from clipfactory_api import settings

    assert settings.load(people, MEMBER)["tiktokMac"]["on"] is True
    assert tenant.account_holder(people, "tiktok", "kid.clips") == MEMBER


def test_a_second_person_cannot_take_the_same_tiktok(people: db.Store) -> None:  # noqa: F811
    tiktok_account.register(people, USER, "kid.clips", NOW)
    with pytest.raises(ApiError) as e:
        tiktok_account.register(people, MEMBER, "kid.clips", NOW)
    assert (e.value.status, e.value.code) == (409, "account_taken")


def test_a_member_cannot_take_the_owners_tiktok(people: db.Store) -> None:  # noqa: F811
    setup.put_account(people, USER, "tiktok", "connected", now=NOW, fields={"handle": "@Lamo.Clips", "accountId": "x"})
    with pytest.raises(ApiError) as e:
        tiktok_account.register(people, MEMBER, "lamo.clips", NOW)
    assert e.value.status == 409
    assert setup.account_item(people, MEMBER, "tiktok") is None


def test_a_member_cannot_take_a_handle_the_owners_helper_posts_to(people: db.Store) -> None:  # noqa: F811
    tiktok_account.register(people, USER, "clips.funded", NOW)  # the owner's helper reports every lane's handle
    with pytest.raises(ApiError):
        tiktok_account.register(people, MEMBER, "clips.funded", NOW)


def test_the_owners_helper_wins_a_handle_a_member_named_first(people: db.Store) -> None:  # noqa: F811
    tiktok_account.register(people, MEMBER, "clips.funded", NOW)  # a member can only say what they see
    tiktok_account.register(people, USER, "clips.funded", NOW)  # the owner is never locked out of their own handle
    with pytest.raises(ApiError):
        tiktok_account.register(people, MEMBER, "clips.funded", NOW)


def test_the_owners_helper_does_not_get_a_member_account(people: db.Store) -> None:  # noqa: F811
    tiktok_account.register(people, USER, "lamo.clips", NOW)
    assert setup.account_item(people, USER, "tiktok") is None


def test_the_account_route_and_upload_accepts_a_mac_tiktok(call: Call, app: App, people: db.Store) -> None:  # noqa: F811
    status, body = call("POST", "/v1/tiktok/mac/account", {"handle": "@Kid.Clips"}, sub=MEMBER)
    assert (status, body) == (200, {"handle": "@kid.clips"})
    status, body = call("POST", "/v1/tiktok/mac/account", {"handle": "no way"}, sub=MEMBER)
    assert status == 400
    status, body = call("GET", "/v1/accounts", sub=MEMBER)
    tiktok = next(a for a in body["accounts"] if a["platform"] == "tiktok")
    assert (tiktok["status"], tiktok["handle"], tiktok["source"]) == ("connected", "@kid.clips", "mac")


def test_the_reviews_are_three_words_the_owner_keeps(call: Call, app: App, people: db.Store) -> None:  # noqa: F811
    assert reviews.read(app.store) == {"meta": "todo", "google": "todo", "tiktok": "todo"}
    status, body = call("PUT", "/v1/users/app-reviews", {"review": "meta", "state": "sent"})
    assert (status, body["reviews"]["meta"]) == (200, "sent")
    assert call("PUT", "/v1/users/app-reviews", {"review": "meta", "state": "nope"})[0] == 400
    assert call("PUT", "/v1/users/app-reviews", {"review": "x", "state": "sent"})[0] == 400
    assert call("GET", "/v1/users/app-reviews", sub=MEMBER)[0] == 403
    assert call("GET", "/v1/users/app-reviews")[1]["reviews"]["meta"] == "sent"

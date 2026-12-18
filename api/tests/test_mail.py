"""Writing to the list: the sanitiser, the email, the setup card, the routes, the queue and the bounce handler
(docs/CONTRACTS.md §112)."""

from __future__ import annotations

import json
from typing import Any

import pytest

from clipfactory_api import db, maillist
from clipfactory_api.app import App
from clipfactory_api.mail import sanitize, sender, template, theme
from clipfactory_api.mail.campaigns import pk_of
from clipfactory_api.signup import consent, join
from conftest import NOW, Call
from mail_support import API, APP, DOMAIN, FakeSes, FakeSqs, mail_deps

ADDRESS = "Example Studio\n1 Example Street"


def _person(store: db.Store, n: int) -> str:
    sub = f"cccccccc-0000-4000-8000-{n:012d}"
    join.create_member(
        store,
        sub,
        email=f"p{n}@example.com",
        name=f"P{n}",
        now=NOW,
        proof=consent.proof("2026-11-15T12:00:00.000Z", "signup"),
    )
    return sub


@pytest.fixture
def ses() -> FakeSes:
    return FakeSes()


@pytest.fixture
def sqs() -> FakeSqs:
    return FakeSqs()


@pytest.fixture
def ready(app: App, ses: FakeSes, sqs: FakeSqs, call: Call) -> App:
    app.mail = mail_deps(ses, sqs)
    app.email_lookup = lambda _sub, _token: "owner@example.test"
    assert call("PUT", "/v1/mail/settings", {"address": ADDRESS, "replyTo": "Reply@Example.com"})[0] == 200
    return app


# --- the sanitiser ---------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("dirty", "clean"),
    [
        ("<p>Hi <b>there</b></p>", "<p>Hi <strong>there</strong></p>"),
        ("<script>alert(1)</script><p>ok</p>", "<p>ok</p>"),
        ('<p onclick="x()" style="color:red">a</p>', "<p>a</p>"),
        ('<a href="javascript:alert(1)">x</a>', "x"),
        ('<a href="http://example.com">x</a>', "x"),
        ('<a href="mailto:a@b.co">x</a>', "x"),
        ('<a href="https://u:p@example.com/">x</a>', "x"),
        (
            '<a href="https://example.com/a?b=1&c=2" target="_blank" onclick="y">x</a>',
            '<a href="https://example.com/a?b=1&amp;c=2">x</a>',
        ),
        ("<img src=x onerror=alert(1)><p>t</p>", "<p>t</p>"),
        ("<div><span>plain</span></div>", "plain"),
        ("<p>a &lt;b&gt; & c</p>", "<p>a &lt;b&gt; &amp; c</p>"),
        ("<p>open <i>never closed", "<p>open <em>never closed</em></p>"),
        ("<style>p{}</style><h2>Big</h2>", "<h2>Big</h2>"),
        ("<ul><li>a<li>b</ul>", "<ul><li>a<li>b</li></li></ul>"),
        ("   ", ""),
        ("<p></p><br>", ""),
    ],
)
def test_the_sanitiser(dirty: str, clean: str) -> None:
    assert sanitize.clean(dirty) == clean


def test_a_huge_body_is_refused() -> None:
    with pytest.raises(ValueError, match="too long"):
        sanitize.clean("a" * (sanitize.MAX_BODY + 1))


def test_the_plain_text_part() -> None:
    body = sanitize.clean(
        '<h2>News</h2><p>Read <a href="https://example.com/x">this</a>.</p><ul><li>one</li><li>two</li></ul>'
    )
    assert sanitize.to_text(body) == "News\n\nRead this (https://example.com/x).\n\n- one\n- two"


# --- the email --------------------------------------------------------------------------------------------------


def test_the_email_has_the_footer_the_theme_and_no_hard_coded_colour() -> None:
    html, text = template.render(
        subject="Hi",
        body_html="<p>Hello</p>",
        unsub_url=f"{APP}/unsubscribe/v1.a.b",
        address=ADDRESS,
        from_name="Clip Factory",
    )
    for want in (
        f"{APP}/unsubscribe/v1.a.b",
        "1 Example Street",
        template.REASON,
        theme.CARD,
        theme.BG,
        "Unsubscribe in one tap",
    ):
        assert want in html
    assert f"{APP}/unsubscribe/v1.a.b" in text
    assert "1 Example Street" in text
    assert "var(--" not in html
    assert "<img" not in html


def test_the_subject_and_name_are_escaped() -> None:
    html, _ = template.render(
        subject="<b>x</b>", body_html="<p>a</p>", unsub_url="https://a.test/u", address="A <b>", from_name="<i>N</i>"
    )
    assert "<b>x</b>" not in html
    assert "&lt;b&gt;x&lt;/b&gt;" in html
    assert "<i>N</i>" not in html


# --- the setup card ---------------------------------------------------------------------------------------------


def test_until_ses_exists_there_is_one_card_with_the_steps(call: Call, app: App) -> None:
    status, body = call("GET", "/v1/mail/status")
    assert status == 200
    assert body["ready"] is False
    assert body["domain"] == ""
    assert body["records"] == []
    assert [s["id"] for s in body["steps"]] == ["domain", "dns", "production", "address"]
    assert not any(s["done"] for s in body["steps"])
    assert "supportUrl" in body
    assert body["productionText"]


def test_the_steps_tick_off_as_they_are_done(call: Call, app: App, ses: FakeSes) -> None:
    app.mail = mail_deps(ses, FakeSqs())
    ses.verified, ses.production = False, False
    body = call("GET", "/v1/mail/status")[1]
    assert [s["done"] for s in body["steps"]] == [True, False, False, False]
    assert [r["name"] for r in body["records"]] == [f"{t}._domainkey.{DOMAIN}" for t in ("aaa", "bbb", "ccc")]
    assert body["records"][0]["value"] == "aaa.dkim.amazonses.com"
    ses.verified, ses.production = True, True
    call("PUT", "/v1/mail/settings", {"address": ADDRESS})
    body = call("GET", "/v1/mail/status")[1]
    assert body["ready"] is True


def test_settings_are_checked(call: Call, app: App) -> None:
    assert call("PUT", "/v1/mail/settings", {"replyTo": "nope"})[0] == 400
    assert call("PUT", "/v1/mail/settings", {"fromName": "<x>"})[0] == 400
    assert call("PUT", "/v1/mail/settings", {"nothing": 1})[0] == 400
    status, body = call("PUT", "/v1/mail/settings", {"fromName": "My News", "address": " A \n\n B "})
    assert (status, body["settings"]["fromName"], body["settings"]["address"]) == (200, "My News", "A\nB")


def test_every_mail_route_is_owner_only(call: Call, app: App) -> None:
    from conftest import OTHER

    for method, path in [
        ("GET", "/v1/mail/status"),
        ("PUT", "/v1/mail/settings"),
        ("POST", "/v1/mail/preview"),
        ("POST", "/v1/mail/test"),
        ("POST", "/v1/mail/send"),
        ("GET", "/v1/mail/campaigns"),
        ("PUT", "/v1/signup/settings"),
    ]:
        status, body = call(method, path, {}, sub=OTHER)
        assert (status, body["error"]["code"]) == (403, "owner_only"), path


# --- preview, test and send ------------------------------------------------------------------------------------


def test_preview_works_before_ses_and_cleans_the_body(call: Call, app: App) -> None:
    status, body = call("POST", "/v1/mail/preview", {"subject": " Hello  you ", "body": "<p>Hi<script>x</script></p>"})
    assert status == 200
    assert body["subject"] == "Hello you"
    assert body["body"] == "<p>Hi</p>"
    assert "Your postal address goes here" in body["html"]
    assert call("POST", "/v1/mail/preview", {"subject": "", "body": "<p>x</p>"})[0] == 400
    assert call("POST", "/v1/mail/preview", {"subject": "s", "body": "<br>"})[0] == 400


def test_sending_is_refused_with_the_steps_until_ready(call: Call, app: App) -> None:
    for path in ("/v1/mail/test", "/v1/mail/send"):
        status, body = call("POST", path, {"subject": "s", "body": "<p>x</p>", "confirmCount": 0})
        assert (status, body["error"]["code"]) == (409, "mail_not_ready")
        assert len(body["error"]["steps"]) == 4


def test_the_test_email_goes_to_the_owner_with_the_real_headers(call: Call, ready: App, ses: FakeSes) -> None:
    status, body = call("POST", "/v1/mail/test", {"subject": "Hello", "body": "<p>Hi</p>"})
    assert (status, body) == (200, {"sent": True})
    (sent,) = ses.sent
    assert sent["Destination"]["ToAddresses"] == ["owner@example.test"]
    simple = sent["Content"]["Simple"]
    assert simple["Subject"]["Data"] == "[Test] Hello"
    headers = {h["Name"]: h["Value"] for h in simple["Headers"]}
    assert headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert headers["List-Unsubscribe"].startswith(f"<{API}/v1/unsub/v1.")
    assert headers["List-Unsubscribe"].endswith(">")
    assert "mailto" not in headers["List-Unsubscribe"]
    assert sent["FromEmailAddress"] == f'"Clip Factory" <hello@{DOMAIN}>'
    assert sent["ReplyToAddresses"] == ["reply@example.com"]
    assert sent["ConfigurationSetName"] == "cf-test-mail"
    assert "1 Example Street" in simple["Body"]["Html"]["Data"]
    assert "1 Example Street" in simple["Body"]["Text"]["Data"]
    assert f"{APP}/unsubscribe/v1." in simple["Body"]["Html"]["Data"]


def test_sandbox_rejection_becomes_the_setup_card(call: Call, ready: App, ses: FakeSes) -> None:
    ses.fail["owner@example.test"] = "MessageRejected"
    status, body = call("POST", "/v1/mail/test", {"subject": "Hello", "body": "<p>Hi</p>"})
    assert (status, body["error"]["code"]) == (409, "mail_not_ready")


def test_send_needs_the_address_and_the_count(call: Call, app: App, ses: FakeSes, sqs: FakeSqs) -> None:
    app.mail = mail_deps(ses, sqs)
    _person(app.store, 1)
    draft = {"subject": "S", "body": "<p>x</p>", "confirmCount": 1}
    assert call("POST", "/v1/mail/send", draft)[1]["error"]["code"] == "mail_not_ready"  # no postal address yet
    call("PUT", "/v1/mail/settings", {"address": ADDRESS})
    status, body = call("POST", "/v1/mail/send", {**draft, "confirmCount": 5})
    assert (status, body["error"]["code"], body["error"]["count"]) == (409, "count_changed", 1)
    assert sqs.entries == []


def test_send_queues_everyone_subscribed_ten_to_a_message(call: Call, ready: App, sqs: FakeSqs) -> None:
    subs = [_person(ready.store, n) for n in range(1, 26)]
    maillist.leave(ready.store, subs[0], NOW)  # left: not counted
    status, body = call(
        "POST",
        "/v1/mail/send",
        {"subject": "News", "body": "<p>x</p>", "confirmCount": 24, "requestId": "req-12345678"},
    )
    assert status == 202
    assert body["campaign"]["total"] == 24
    assert body["campaign"]["status"] == "sending"
    queued = [json.loads(e["MessageBody"]) for e in sqs.entries]
    assert [len(m["s"]) for m in queued] == [10, 10, 4]
    assert sorted(s for m in queued for s in m["s"]) == sorted(subs[1:])
    assert {m["c"] for m in queued} == {"req-12345678"}
    # a double tap with the same request id makes no second campaign
    again = call(
        "POST",
        "/v1/mail/send",
        {"subject": "News", "body": "<p>x</p>", "confirmCount": 24, "requestId": "req-12345678"},
    )[1]
    assert again["repeat"] is True
    assert len(sqs.entries) == 3
    listed = call("GET", "/v1/mail/campaigns")[1]["campaigns"]
    assert [(c["subject"], c["total"], c["sent"]) for c in listed] == [("News", 24, 0)]


def test_nobody_on_the_list_is_a_kind_no(call: Call, ready: App) -> None:
    status, body = call("POST", "/v1/mail/send", {"subject": "S", "body": "<p>x</p>", "confirmCount": 0})
    assert (status, body["error"]["code"]) == (409, "conflict")


# --- the sender ------------------------------------------------------------------------------------------------


def _queued(ready: App, call: Call, count: int) -> tuple[list[str], dict[str, Any]]:
    subs = [_person(ready.store, n) for n in range(1, count + 1)]
    call(
        "POST",
        "/v1/mail/send",
        {"subject": "News", "body": "<p>x</p>", "confirmCount": count, "requestId": "camp-0001-xx"},
    )
    records = [{"body": e["MessageBody"]} for e in ready.mail.sqs.entries]  # type: ignore[union-attr]
    return subs, {"Records": [{**r, "eventSource": "aws:sqs"} for r in records]}


def test_the_sender_sends_once_per_person_and_counts(call: Call, ready: App, ses: FakeSes) -> None:
    subs, event = _queued(ready, call, 3)
    naps: list[float] = []
    sender.handle_queue(ready.store, ready.mail, event["Records"], sleep=naps.append, rate=5)  # type: ignore[arg-type]
    assert len(ses.sent) == 3
    assert naps == [0.2, 0.2, 0.2]
    sender.handle_queue(ready.store, ready.mail, event["Records"], sleep=naps.append, rate=5)  # type: ignore[arg-type]
    assert len(ses.sent) == 3  # a retried message sends nobody twice
    meta = ready.store.get(pk_of("camp-0001-xx"), "META")
    assert meta is not None
    assert (meta["sent"], meta["skipped"], meta["failed"]) == (3, 0, 0)
    claim = ready.store.get(pk_of("camp-0001-xx"), f"R#{subs[0]}")
    assert claim is not None
    assert claim["status"] == "sent"
    assert claim["messageId"].startswith("msg-")
    assert claim["ttl"]
    assert call("GET", "/v1/mail/campaigns")[1]["campaigns"][0]["status"] == "done"


def test_someone_who_left_in_the_meantime_is_skipped(call: Call, ready: App, ses: FakeSes) -> None:
    subs, event = _queued(ready, call, 3)
    maillist.leave(ready.store, subs[1], NOW)
    sender.handle_queue(ready.store, ready.mail, event["Records"], sleep=lambda _s: None)  # type: ignore[arg-type]
    assert sorted(m["Destination"]["ToAddresses"][0] for m in ses.sent) == ["p1@example.com", "p3@example.com"]
    meta = ready.store.get(pk_of("camp-0001-xx"), "META")
    assert meta is not None
    assert (meta["sent"], meta["skipped"]) == (2, 1)


def test_one_failure_does_not_stop_the_rest(call: Call, ready: App, ses: FakeSes) -> None:
    _subs, event = _queued(ready, call, 3)
    ses.fail["p2@example.com"] = "MessageRejected"
    sender.handle_queue(ready.store, ready.mail, event["Records"], sleep=lambda _s: None)  # type: ignore[arg-type]
    meta = ready.store.get(pk_of("camp-0001-xx"), "META")
    assert meta is not None
    assert (meta["sent"], meta["failed"]) == (2, 1)


def test_throttling_puts_the_person_back_and_retries_the_message(call: Call, ready: App, ses: FakeSes) -> None:
    subs, event = _queued(ready, call, 2)
    ses.fail["p1@example.com"] = "TooManyRequestsException"
    with pytest.raises(sender.Throttled):
        sender.handle_queue(ready.store, ready.mail, event["Records"], sleep=lambda _s: None)  # type: ignore[arg-type]
    assert ready.store.get(pk_of("camp-0001-xx"), f"R#{subs[0]}") is None  # not claimed: the retry sends it
    ses.fail.clear()
    sender.handle_queue(ready.store, ready.mail, event["Records"], sleep=lambda _s: None)  # type: ignore[arg-type]
    assert len(ses.sent) == 2


# --- bounces and complaints --------------------------------------------------------------------------------------


def _sns(kind: str, sub: str, **extra: Any) -> list[dict[str, Any]]:
    message = {"eventType": kind, "mail": {"tags": {"sub": [sub]}}, **extra}
    return [{"EventSource": "aws:sns", "Sns": {"Message": json.dumps(message)}}]


def test_a_hard_bounce_stops_mail_to_that_address(ready: App) -> None:
    sub = _person(ready.store, 1)
    sender.handle_events(ready.store, _sns("Bounce", sub, bounce={"bounceType": "Transient"}), NOW)
    assert maillist.subscribers(ready.store) != []
    sender.handle_events(ready.store, _sns("Bounce", sub, bounce={"bounceType": "Permanent"}), NOW)
    assert maillist.subscribers(ready.store) == []
    row = maillist.row_of(ready.store, sub)
    assert row is not None
    assert row["state"] == "bounced"


def test_a_spam_complaint_counts_as_leaving(call: Call, ready: App) -> None:
    sub = _person(ready.store, 1)
    sender.handle_events(ready.store, _sns("Complaint", sub), NOW)
    row = maillist.row_of(ready.store, sub)
    assert row is not None
    assert row["state"] == "complained"
    assert call("GET", "/v1/jobs", sub=sub)[1]["error"]["code"] == "list_paused"


def test_junk_events_are_ignored(ready: App) -> None:
    sender.handle_events(ready.store, [{"Sns": {"Message": "not json"}}, {"Sns": {"Message": "{}"}}], NOW)


# --- the owner's sign-up switch -------------------------------------------------------------------------------


def test_the_owner_sets_the_switch_the_cap_and_the_limit(call: Call, app: App) -> None:
    status, body = call("GET", "/v1/signup/settings")
    assert (status, body["open"], body["dailyCap"], body["jobLimit"]) == (200, False, 20, 20)
    assert call("GET", "/v1/signup/status", sub=None)[1] == {"open": False, "full": False}  # public
    status, body = call("PUT", "/v1/signup/settings", {"open": True, "dailyCap": 7, "jobLimit": 5})
    assert (status, body["open"], body["dailyCap"], body["jobLimit"]) == (200, True, 7, 5)
    assert call("GET", "/v1/signup/status", sub=None)[1] == {"open": True, "full": False}
    for bad in ({"open": "yes"}, {"dailyCap": -1}, {"dailyCap": 100000}, {"jobLimit": True}, {}, {"x": 1}):
        assert call("PUT", "/v1/signup/settings", bad)[0] == 400


def test_the_api_builds_its_own_unsubscribe_address_from_the_request(call: Call, ready: App, ses: FakeSes) -> None:
    from dataclasses import replace

    ready.mail = replace(ready.mail, api_url="")  # type: ignore[type-var]
    from clipfactory_api.http import dispatch
    from clipfactory_api.routes import ROUTES
    from conftest import make_event

    event = make_event("POST", "/v1/mail/test", {"subject": "S", "body": "<p>x</p>"})
    event["headers"]["host"] = "abc.execute-api.eu-north-1.amazonaws.com"
    assert dispatch(event, ready, ROUTES)["statusCode"] == 200
    headers = {h["Name"]: h["Value"] for h in ses.sent[0]["Content"]["Simple"]["Headers"]}
    assert headers["List-Unsubscribe"].startswith("<https://abc.execute-api.eu-north-1.amazonaws.com/v1/unsub/")

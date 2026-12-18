"""The invite email and its Cognito CustomMessage trigger (CONTRACTS §109)."""

from __future__ import annotations

import logging
from typing import Any

import pytest

from clipfactory_api.invite_email import handler
from clipfactory_api.invite_email.template import first_name, welcome_link


def _event(source: str = "CustomMessage_AdminCreateUser", **attrs: str) -> dict[str, Any]:
    return {
        "triggerSource": source,
        "request": {
            "codeParameter": "{####}",
            "usernameParameter": "{username}",
            "userAttributes": {"email": attrs.get("email", "sam@example.com"), "name": attrs.get("name", "Sam")},
            "clientMetadata": attrs.get("meta") or {},
        },
        "response": {"smsMessage": None, "emailMessage": None, "emailSubject": None},
    }


@pytest.fixture(autouse=True)
def _env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_URL", "https://app.example.test/")


def test_invite_has_button_code_and_raw_link() -> None:
    out = handler(_event())
    html = out["response"]["emailMessage"]
    assert "{####}" in html  # Cognito requires both placeholders
    assert "{username}" in html
    assert "https://app.example.test/welcome#e=sam%40example.com&amp;c={####}" in html
    assert "Open Clip Factory" in html
    assert "Hi Sam" in html
    assert "7 days" in html
    assert "?" not in out["response"]["emailMessage"].split("/welcome")[1].split('"')[0]  # no query string
    assert out["response"]["emailSubject"] == "Welcome to Clip Factory"


def test_name_and_email_are_escaped() -> None:
    out = handler(_event(name="<script>alert(1)</script> Bob", email='a"b@example.com'))
    html = out["response"]["emailMessage"]
    assert "<script>" not in html
    assert "&lt;script&gt;" in html
    assert 'a"b' not in html


def test_client_metadata_name_wins() -> None:
    out = handler(_event(name="Old", meta={"name": "Zed Zed"}))
    assert "Hi Zed" in out["response"]["emailMessage"]


def test_a_new_password_email_is_not_an_invitation() -> None:
    out = handler(_event(meta={"kind": "reset", "name": "Sam"}))
    assert out["response"]["emailSubject"] == "Your new Clip Factory password"
    html = out["response"]["emailMessage"]
    assert "new secret code" in html
    assert "You are invited" not in html
    assert "{####}" in html


def test_forgot_password_gets_code_email() -> None:
    out = handler(_event("CustomMessage_ForgotPassword"))
    assert "{####}" in out["response"]["emailMessage"]
    assert out["response"]["emailSubject"] == "Your Clip Factory code"


def test_other_triggers_untouched() -> None:
    ev = _event("CustomMessage_Authentication")
    assert handler(ev)["response"]["emailMessage"] is None


@pytest.mark.parametrize("source", ["CustomMessage_SignUp", "CustomMessage_ResendCode"])
def test_signup_code_email(source: str) -> None:
    out = handler(_event(source))
    assert out["response"]["emailSubject"] == "Your Clip Factory sign-up code"
    html = out["response"]["emailMessage"]
    assert "{####}" in html
    assert "finish signing up" in html


def test_emails_wear_the_generated_theme() -> None:
    from clipfactory_api.mail import theme

    html = handler(_event())["response"]["emailMessage"]
    assert theme.CARD in html
    assert theme.ACCENT in html


def test_failure_returns_event_and_never_logs_the_password(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.delenv("APP_URL")
    ev = _event()
    ev["request"]["codeParameter"] = "S3cretPass"
    with caplog.at_level(logging.DEBUG):
        out = handler(ev)
    assert out is ev
    assert out["response"]["emailMessage"] is None
    assert "S3cretPass" not in caplog.text
    assert "sam@example.com" not in caplog.text


def test_helpers() -> None:
    assert first_name("  Ann   Lee ") == "Ann"
    assert first_name("") == ""
    assert welcome_link("https://x.test/", "a+b@c.d", "{####}") == "https://x.test/welcome#e=a%2Bb%40c.d&c={####}"

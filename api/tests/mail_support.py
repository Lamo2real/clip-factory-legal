"""Fakes for the email list tests (docs/CONTRACTS.md §111): SES v2, SQS and the app's mail deps."""

from __future__ import annotations

from typing import Any

from clipfactory_api.mail.deps import MailDeps
from fakes import client_error

DOMAIN = "mail.example.test"
APP = "https://app.example.test"
API = "https://api.example.test"
KEYS = {"v1": b"k" * 32}


class FakeSes:
    def __init__(self, *, verified: bool = True, production: bool = True) -> None:
        self.verified = verified
        self.production = production
        self.sent: list[dict[str, Any]] = []
        self.fail: dict[str, str] = {}  # address -> error code

    def get_email_identity(self, **kw: Any) -> dict[str, Any]:
        assert kw["EmailIdentity"] == DOMAIN
        return {"VerifiedForSendingStatus": self.verified, "DkimAttributes": {"Tokens": ["aaa", "bbb", "ccc"]}}

    def get_account(self) -> dict[str, Any]:
        return {"ProductionAccessEnabled": self.production}

    def send_email(self, **kw: Any) -> dict[str, Any]:
        to = kw["Destination"]["ToAddresses"][0]
        if to in self.fail:
            raise client_error(self.fail[to])
        self.sent.append(kw)
        return {"MessageId": f"msg-{len(self.sent)}"}


class FakeSqs:
    def __init__(self) -> None:
        self.entries: list[dict[str, Any]] = []

    def send_message_batch(self, **kw: Any) -> dict[str, Any]:
        assert len(kw["Entries"]) <= 10
        self.entries += kw["Entries"]
        return {"Successful": [{"Id": e["Id"]} for e in kw["Entries"]]}


def mail_deps(ses: FakeSes | None = None, sqs: FakeSqs | None = None, *, domain: str = DOMAIN) -> MailDeps:
    return MailDeps(
        keys=lambda: dict(KEYS),
        api_url=API,
        app_url=APP,
        domain=domain,
        config_set="cf-test-mail",
        queue_url="https://sqs.example/queue",
        ses=ses or FakeSes(),
        sqs=sqs or FakeSqs(),
    )

"""GET /v1/numbers: the best hour to post on each app and the weekly totals kept for good (docs/CONTRACTS.md §82).

Read only. The items are written once a day by ``cf-prod-learn`` (``numbers.py``); nothing here writes or starts work.
"""

from __future__ import annotations

from .. import numbers
from ..app import App
from ..http import Request, Response, ok


def get_numbers(app: App, req: Request) -> Response:
    return ok({"numbers": numbers.public_numbers(app.store, req.user_id)})

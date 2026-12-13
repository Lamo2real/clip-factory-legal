"""Split screen (docs/CONTRACTS.md §75, ADR-140): the clip on the top half, the owner's own game video on the bottom.

``POST /v1/jobs`` may carry ``splitScreen: {game, gameName?, key, filename}``. It is off unless the owner ticks it, and
once ticked the game kind and the owner's own uploaded video are both required. The video goes up like a job's video
(``POST /v1/uploads``, under ``uploads/{userId}/``); the job keeps this small map only, public, and the agent stacks
the two when it cuts each clip. A job without it is exactly what it was."""

from __future__ import annotations

from typing import Any

from . import s3, validate
from .errors import bad_request

GAMES = ("subway_surfers", "minecraft_parkour", "other")
MAX_GAME_NAME = 40
MAX_FILENAME = 255
FIELDS = frozenset({"game", "gameName", "key", "filename"})

# The owner's sentences; the web's mock API (web/src/api/mock/index.ts) uses the same words.
PICK_GAME = "Pick which game it is."
NAME_GAME = "Type the game's name."
ADD_VIDEO = "Add your game video."
NOT_YOURS = "That video does not belong to you."
GONE = "We could not find your game video. Add it again."
NOT_CAMPAIGN = "Split screen is not for campaign clips."


def parse(media: Any, user_id: str, value: Any, *, campaign: bool = False) -> dict[str, str] | None:
    """The job's ``splitScreen`` map, or None when the body has none (``null`` counts as none: not ticked)."""
    if value is None:
        return None
    if campaign:
        raise bad_request(NOT_CAMPAIGN, "splitScreen")
    item = validate.obj(value, "splitScreen")
    validate.only_keys(item, FIELDS)
    game = item.get("game")
    if game not in GAMES:
        raise bad_request(PICK_GAME, "splitScreen.game")
    out: dict[str, str] = {"game": str(game)}
    raw_name = item.get("gameName")
    if game == "other":
        name = " ".join(raw_name.split()) if isinstance(raw_name, str) else ""
        if not name or len(name) > MAX_GAME_NAME:
            raise bad_request(NAME_GAME, "splitScreen.gameName")
        out["gameName"] = name
    elif raw_name is not None and not isinstance(raw_name, str):
        raise bad_request(NAME_GAME, "splitScreen.gameName")  # a picked game needs no name; a stray one is dropped
    key = item.get("key")
    if not isinstance(key, str) or not key.strip():
        raise bad_request(ADD_VIDEO, "splitScreen.key")
    if len(key) > 1024 or not key.startswith(s3.upload_prefix(user_id)) or not s3.is_safe_key(key):
        raise bad_request(NOT_YOURS, "splitScreen.key")
    filename = validate.string(item, "filename", required=False, max_len=MAX_FILENAME) or key.rsplit("/", 1)[-1]
    if media.head(key) is None:
        raise bad_request(GONE, "splitScreen.key")
    out["key"] = key
    out["filename"] = filename
    return out

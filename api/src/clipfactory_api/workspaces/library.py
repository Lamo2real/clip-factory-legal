"""Library lists and filtered pages (docs/CONTRACTS.md §45.12).

The Library lists only ``ASSET#`` items of its workspace (never S3 listings), newest first, filtered by kind, story or
character, with presigned links; "Design with AI" pictures (``design_ref``) are left out unless asked for by kind. ``filtered_page`` pages through one sort-key prefix keeping only the items a filter
accepts; its cursor is the key of the last item returned, checked by ``db.decode_cursor`` to be the caller's own.
"""

from __future__ import annotations

import contextlib
from collections.abc import Callable, Mapping
from typing import Any, Final

from .. import db
from ..errors import conflict, not_found
from ..log import log
from . import guard, shapes
from . import types as ws
from .expr import Update

Item = dict[str, Any]
SCAN_PAGE = 100


def filtered_page(
    store: db.Store,
    pk: str,
    prefix: str,
    keep: Callable[[Item], bool],
    *,
    limit: int,
    cursor: str | None,
) -> tuple[list[Item], str | None]:
    start: Mapping[str, Any] | None = db.decode_cursor(cursor, pk, prefix)
    found: list[Item] = []
    while True:
        page = store.query_page(pk, prefix, newest_first=True, limit=max(limit, SCAN_PAGE), start_key=start)
        for item in page.items:
            if keep(item):
                found.append(item)
                if len(found) == limit:
                    return found, db.encode_cursor({"pk": item["pk"], "sk": item["sk"]})
        if not page.last_key:
            return found, None
        start = page.last_key


def parents(store: db.Store, user_id: str, workspace_id: str, items: list[Item]) -> dict[str, Item]:
    """``story:{id}`` / ``character:{id}`` → the stories and characters the files belong to (only this workspace's)."""
    pk = ws.workspace_pk(user_id, workspace_id)
    keys: set[tuple[str, str]] = set()
    for item in items:
        if item.get("storyId"):
            keys.add((pk, f"{ws.STORY_SK}{item['storyId']}"))
        if item.get("characterId"):
            keys.add((pk, f"{ws.CHAR_SK}{item['characterId']}"))
    out: dict[str, Item] = {}
    for found in store.batch_get(sorted(keys)) if keys else []:
        if not guard.owned(found, user_id, workspace_id):
            continue
        if found.get("type") == ws.TYPE_STORY:
            out[f"story:{found['storyId']}"] = dict(found)
        elif found.get("type") == ws.TYPE_CHARACTER:
            out[f"character:{found['characterId']}"] = dict(found)
    return out


def titles(store: db.Store, user_id: str, workspace_id: str, items: list[Item]) -> dict[str, str]:
    """``storyId``/``characterId`` → the story's current title or the character's name (only this workspace's)."""
    return _titles(parents(store, user_id, workspace_id, items))


def _titles(found: Mapping[str, Item]) -> dict[str, str]:
    return {
        name: str(item.get("title") if item.get("type") == ws.TYPE_STORY else item.get("name") or "")
        for name, item in found.items()
    }


def title_for(item: Mapping[str, Any], names: Mapping[str, str]) -> str:
    if item.get("storyId") and f"story:{item['storyId']}" in names:
        return names[f"story:{item['storyId']}"]
    if item.get("characterId") and f"character:{item['characterId']}" in names:
        return names[f"character:{item['characterId']}"]
    return ""


def asset_filter(
    user_id: str,
    workspace_id: str,
    *,
    kind: str | None,
    story_id: str | None,
    character_id: str | None,
    story_ids: frozenset[str] | None = None,
) -> Callable[[Item], bool]:
    """``story_ids`` (§45.44, ``?seriesId=``): only the files of those stories; a file with no story is left out."""

    def keep(item: Item) -> bool:
        if item.get("type") != ws.TYPE_ASSET or not guard.owned(item, user_id, workspace_id):
            return False
        if kind and item.get("kind") != kind:
            return False
        if not kind and item.get("kind") in shapes.LIBRARY_HIDDEN:
            return False  # "Design with AI" pictures are not Library files (§45.6)
        if story_id and item.get("storyId") != story_id:
            return False
        if story_ids is not None and item.get("storyId") not in story_ids:
            return False
        return not (character_id and item.get("characterId") != character_id)

    return keep


def library_items(
    store: db.Store, presign: shapes.Presign, user_id: str, workspace_id: str, items: list[Item]
) -> list[dict[str, Any]]:
    found = parents(store, user_id, workspace_id, items)
    names = _titles(found)
    out = []
    for item in items:
        public = shapes.public_asset(item, presign, user_id, title=title_for(item, names))
        if public is not None:
            story = found.get(f"story:{item['storyId']}") if item.get("storyId") else None
            character = found.get(f"character:{item['characterId']}") if item.get("characterId") else None
            public["inUse"] = needed_by(item, story, character) is not None
            out.append(public)
    return out


# --- deleting one file (the owner's "Nothing should not be deletable", 29 Nov) -----------------------------------

NOT_FOUND: Final = "We could not find that file."
IN_USE: Final = "The video needs this file. Delete the whole video in Production instead."
CHARACTER_PICTURE: Final = "This is the character's own picture. Change it on the character's page."
BEING_MADE: Final = "This video is being made. Try again when it is done."
# The files a video plays or is remade from, while they are its current ones (``meta.current``, missing = 1).
NEEDED_KINDS: Final = frozenset({"final_video", "storyboard", "scene_still", "scene_clip"})


def _is_current(asset: Mapping[str, Any]) -> bool:
    meta = asset.get("meta") if isinstance(asset.get("meta"), Mapping) else {}
    return int((meta or {}).get("current", 1) or 0) != 0


def story_keys(story: Mapping[str, Any]) -> set[str]:
    """The files a story itself names (its script, video and scene pictures; the cover is cleared, not kept)."""
    named = {str(story[k]) for k in ("scriptKey", "videoKey") if story.get(k)}
    stills = story.get("stillKeys") if isinstance(story.get("stillKeys"), Mapping) else {}
    return named | {str(v) for v in (stills or {}).values() if v}


def _character_keys(character: Mapping[str, Any]) -> tuple[set[str], set[str]]:
    """The keys and asset ids of a character's own pictures (its references and its portrait)."""
    pictures = [r for r in character.get("references") or [] if isinstance(r, Mapping)]
    if isinstance(character.get("portrait"), Mapping):
        pictures.append(character["portrait"])
    return {str(p["key"]) for p in pictures if p.get("key")}, {str(p["assetId"]) for p in pictures if p.get("assetId")}


def needed_by(
    asset: Mapping[str, Any], story: Mapping[str, Any] | None, character: Mapping[str, Any] | None
) -> str | None:
    """Why this file can't be deleted on its own (the sentence), or None: a video's current final video, storyboard,
    scene pictures and scene clips, and every file the story names, stay while the video does; a character's own
    pictures are changed on its page. Older versions, the WebM and MOV copies, covers, captions, sounds and copies of
    pictures may go (a remake makes a missing sound or caption file again)."""
    key = str(asset.get("key") or "")
    if story is not None:
        if asset.get("kind") in NEEDED_KINDS and _is_current(asset):
            return IN_USE
        if key in story_keys(story):
            return IN_USE
    if character is not None:
        keys, ids = _character_keys(character)
        if key in keys or str(asset.get("assetId") or "") in ids:
            return CHARACTER_PICTURE
    return None


def _newest_writer(assets: list[Item]) -> Item | None:
    writers = [a for a in assets if a.get("kind") == "storyboard" and (a.get("meta") or {}).get("by") == "writer"]
    return max(writers, key=lambda a: int(a.get("version") or 0), default=None)


def delete_asset(app: Any, user_id: str, workspace_id: str, asset_id: str, *, at: str) -> None:
    """Deletes one Library file: its ``ASSET#`` row, then its S3 object unless another row or the story still names
    it. 404 when it is not this workspace's Library file; 409 (with what to do) when the video or character needs it,
    or while its video is being made. A cover the story shows is taken off the story too."""
    store: db.Store = app.store
    pk = ws.workspace_pk(user_id, workspace_id)
    asset = store.get(pk, f"{ws.ASSET_SK}{asset_id}")
    if (
        asset is None
        or asset.get("type") != ws.TYPE_ASSET
        or not guard.owned(dict(asset), user_id, workspace_id)
        or asset.get("kind") in shapes.LIBRARY_HIDDEN
    ):
        raise not_found(NOT_FOUND)
    found = parents(store, user_id, workspace_id, [asset])
    story = found.get(f"story:{asset['storyId']}") if asset.get("storyId") else None
    character = found.get(f"character:{asset['characterId']}") if asset.get("characterId") else None
    if story is not None and (story.get("currentJobId") or story.get("status") == "producing"):
        raise conflict(BEING_MADE)
    why = needed_by(asset, story, character)
    key = str(asset.get("key") or "")
    others = [
        a
        for a in store.query_all(pk, ws.ASSET_SK)
        if a.get("assetId") != asset_id and guard.owned(dict(a), user_id, workspace_id)
    ]
    if why is None and story is not None and asset.get("kind") == "storyboard":
        own = [a for a in others if a.get("storyId") == asset.get("storyId")] + [dict(asset)]
        newest = _newest_writer(own)
        if newest is not None and newest.get("assetId") == asset_id:
            why = IN_USE  # the writer's newest storyboard: an edit of the script is checked against it
    if why is not None:
        raise conflict(why)
    if story is not None and key and story.get("coverKey") == key:
        drop = Update(pk, str(story["sk"]), sets={"updatedAt": at}, removes=["coverKey"]).bump()
        with contextlib.suppress(db.ConditionFailed):  # changed meanwhile: the cover link simply stays
            drop.equals("userId", user_id).equals("workspaceId", workspace_id).equals("coverKey", key).run(store)
    if not store.delete_if(pk, str(asset["sk"]), {"userId": [user_id], "workspaceId": [workspace_id]}):
        raise not_found(NOT_FOUND)
    named = {str(a.get("key")) for a in others if a.get("key")}
    if story is not None:
        named |= story_keys(story)
    if not key or key in named or not _inside(user_id, workspace_id, key):
        return
    objects = [key, key.removesuffix(".json") + ".writer.json"] if key.endswith(".json") else [key]
    for name in objects:
        if name != key and name in named:
            continue
        try:
            app.media.delete(name)
        except Exception as e:  # the row is gone; a file left behind costs a little space, never a broken page
            log("warning", "ws.library_file_left", error=type(e).__name__, assetId=asset_id)


def _inside(user_id: str, workspace_id: str, key: str) -> bool:
    return key.startswith(ws.s3_prefix(user_id, workspace_id)) and ".." not in key

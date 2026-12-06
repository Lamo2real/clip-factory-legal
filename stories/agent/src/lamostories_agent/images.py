"""Every picture sent to a model goes through here (docs/CONTRACTS.md §45.33): chat attachments, design references,
reference-video frames, the final review's frames and portraits.

The picture is scaled so its long edge is at most 1568 px (or a smaller ``long_edge``: a person design's 4 to 6 photos go
at 1024 px, a vehicle design's 5 to 8 at 1280 px), re-encoded to JPEG at about quality 85 (which also drops
EXIF and GPS), and stepped down until it is at most 3.5 MB. A picture ffmpeg cannot open fails with the owner's
sentence."""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any, Literal

from .util import UserFacingError, log

LONG_EDGE = 1568
MAX_BYTES = int(3.5 * 1024 * 1024)
CANNOT_OPEN = "I can't open that picture. Try a screenshot or a photo."
# ffmpeg's JPEG scale: 2 is the best; 4 is about quality 85. Then smaller sizes if the file is still too big.
_STEPS: tuple[tuple[int, int], ...] = ((LONG_EDGE, 4), (LONG_EDGE, 7), (1200, 7), (900, 9), (640, 12), (480, 16))


def _encode(path: Path, edge: int, q: int) -> bytes:
    vf = (
        f"scale=w='min(iw,{edge})':h='min(ih,{edge})':force_original_aspect_ratio=decrease,"
        "pad=ceil(iw/2)*2:ceil(ih/2)*2,format=yuvj420p"
    )
    r = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-i", str(path), "-map_metadata", "-1", "-frames:v", "1",
         "-vf", vf, "-q:v", str(q), "-f", "image2", "-c:v", "mjpeg", "pipe:1"],
        capture_output=True,
        timeout=120,
        check=False,
    )  # fmt: skip
    if r.returncode != 0 or not r.stdout.startswith(b"\xff\xd8"):
        raise ValueError(r.stderr.decode("utf-8", "replace")[-300:])
    return r.stdout


def to_model_image(path: Path, long_edge: int = LONG_EDGE) -> bytes:
    """The picture as a JPEG a model may take (≤ ``long_edge`` px long edge, 1568 by default, ≤ 3.5 MB, no EXIF).
    Synchronous: call it from a worker thread. Raises ``UserFacingError(CANNOT_OPEN)`` when it cannot be read."""
    data = b""
    limit = max(64, min(LONG_EDGE, int(long_edge)))
    steps = list(dict.fromkeys((min(edge, limit), q) for edge, q in _STEPS))
    for edge, q in steps:
        try:
            data = _encode(path, edge, q)
        except (OSError, ValueError, subprocess.SubprocessError) as e:
            log("warn", "stories.picture_unreadable", detail=str(e)[:300])
            raise UserFacingError(CANNOT_OPEN) from e
        if len(data) <= MAX_BYTES:
            return data
    raise UserFacingError(CANNOT_OPEN)


# The JPEG start-of-frame markers that carry the picture's size (baseline, extended, progressive, lossless...).
_SOF = {0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF}


def jpeg_size(data: bytes) -> tuple[int, int] | None:
    """The (width, height) a JPEG made by ``to_model_image`` declares in its frame header, or None when the bytes are
    not a JPEG that says. Reads the header only; never decodes the picture."""
    if not data.startswith(b"\xff\xd8"):
        return None
    i = 2
    while i + 4 <= len(data):
        if data[i] != 0xFF:
            return None
        marker = data[i + 1]
        if marker == 0xFF:  # fill byte
            i += 1
            continue
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:  # markers with no length
            i += 2
            continue
        length = int.from_bytes(data[i + 2 : i + 4], "big")
        if length < 2:
            return None
        if marker in _SOF:
            if i + 9 > len(data):
                return None
            h = int.from_bytes(data[i + 5 : i + 7], "big")
            w = int.from_bytes(data[i + 7 : i + 9], "big")
            return (w, h) if w > 0 and h > 0 else None
        i += 2 + length
    return None


def jpeg_orientation(data: bytes) -> int | None:
    """The EXIF Orientation (1 to 8) a JPEG's header says, or None when it is not a JPEG or says none. Reads the
    header only. ``to_model_image`` drops the tag without turning the pixels, so any value but 1 means the model saw
    the photo turned or mirrored from how a browser shows it (§68)."""
    if not data.startswith(b"\xff\xd8"):
        return None
    i = 2
    while i + 4 <= len(data):
        if data[i] != 0xFF:
            return None
        marker = data[i + 1]
        if marker == 0xFF:
            i += 1
            continue
        if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
            i += 2
            continue
        if marker in (0xDA, 0xD9):  # the picture data starts: no EXIF came before it
            return None
        length = int.from_bytes(data[i + 2 : i + 4], "big")
        if length < 2:
            return None
        if marker == 0xE1 and data[i + 4 : i + 10] == b"Exif\x00\x00":
            return _tiff_orientation(data[i + 10 : i + 2 + length])
        i += 2 + length
    return None


def _tiff_orientation(tiff: bytes) -> int | None:
    order: Literal["little", "big"]
    if tiff[:2] == b"II":
        order = "little"
    elif tiff[:2] == b"MM":
        order = "big"
    else:
        return None
    if len(tiff) < 8:
        return None
    ifd = int.from_bytes(tiff[4:8], order)
    if ifd + 2 > len(tiff):
        return None
    count = int.from_bytes(tiff[ifd : ifd + 2], order)
    for k in range(count):
        at = ifd + 2 + 12 * k
        if at + 12 > len(tiff):
            return None
        if int.from_bytes(tiff[at : at + 2], order) == 0x0112:
            value = int.from_bytes(tiff[at + 8 : at + 10], order)
            return value if 1 <= value <= 8 else None
    return None


def image_block(jpeg: bytes) -> dict[str, Any]:
    """A Converse content block for a picture made by ``to_model_image``."""
    return {"image": {"format": "jpeg", "source": {"bytes": jpeg}}}

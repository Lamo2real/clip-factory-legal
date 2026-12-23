"""Reads a PDF's words and JPEG pictures with the standard library alone, for a model whose Converse takes no document
block (GPT 6.3 Astra, ADR-185). The agent image ships no PDF library and ffmpeg draws no PDF, so pages are not
rendered: text comes from each page's content streams through its fonts' own maps, and a picture is only taken where
the PDF already holds it as a JPEG (scans, photos). ``lost`` says when something was left behind, so the owner is
told instead of the model quietly seeing less."""

from __future__ import annotations

import re
import zlib
from dataclasses import dataclass, field

MAX_INFLATE = 32 * 1024 * 1024  # all compressed streams of one file together
MAX_CODES = 100_000  # all fonts' letter maps of one file together
MAX_CMAP_BYTES = 1024 * 1024
_OBJ = re.compile(rb"(?<![0-9])(\d+)\s+\d+\s+obj\b")
_STREAM = re.compile(rb"(?<!end)stream\r?\n")
_REF = rb"\s*(\d+)\s+\d+\s+R"
_PAGE = re.compile(rb"/Type\s*/Page(?![a-zA-Z])")
_TOKEN = re.compile(
    rb"\((?:\\.|[^\\()]|\((?:\\.|[^\\()])*\))*\)|<<|>>|<[0-9A-Fa-f\s]*>|\[|\]|/[^\s()<>\[\]/%]*|[^\s()<>\[\]/%]+",
    re.DOTALL,
)
_INLINE_END = re.compile(rb"\sEI(?![A-Za-z])")
_PAINT = frozenset({b"f", b"F", b"f*", b"S", b"s", b"B", b"B*", b"b", b"b*"})
_GAP = "\x01"  # a sideways move: a space only on a page whose strings hold none (else it is kerning inside a word)
_ESCAPES = {b"n": b"\n", b"r": b"\r", b"t": b"\t", b"b": b"\b", b"f": b"\f"}


@dataclass
class Pdf:
    text: str = ""
    jpegs: list[bytes] = field(default_factory=list)
    lost: bool = False  # part of the file could not be read


@dataclass
class _Object:
    head: bytes
    raw: bytes | None = None  # the stream as stored


class _File:
    def __init__(self, data: bytes) -> None:
        self.budget = MAX_INFLATE
        self.objects: dict[int, _Object] = {}
        self.codes = MAX_CODES
        self.cmaps: dict[int, tuple[int, dict[int, str]]] = {}
        at = 0
        # Each search starts where the last object ended: one pass, however many "obj" words have no end.
        while m := _OBJ.search(data, at):
            stop = data.find(b"endobj", m.end())
            if stop < 0:
                break
            at = stop + len(b"endobj")
            body = data[m.end() : stop]
            s = _STREAM.search(body)
            if s is None:
                self.objects[int(m.group(1))] = _Object(body)
                continue
            end = body.rfind(b"endstream")
            raw = body[s.end() : end if end >= 0 else len(body)]
            self.objects[int(m.group(1))] = _Object(body[: s.start()], raw.removesuffix(b"\n").removesuffix(b"\r"))
        # Most PDFs since 1.5 keep their page and font objects packed inside compressed object streams.
        for o in list(self.objects.values()):
            if re.search(rb"/Type\s*/ObjStm", o.head):
                self._unpack(o)

    def _unpack(self, o: _Object) -> None:
        data = self.stream(o)
        first, n = re.search(rb"/First\s+(\d+)", o.head), re.search(rb"/N\s+(\d+)", o.head)
        if data is None or first is None or n is None:
            return
        start = int(first.group(1))
        nums = [int(x) for x in data[:start].split()[: 2 * int(n.group(1))]]
        pairs = list(zip(nums[::2], nums[1::2], strict=False))
        for i, (num, at) in enumerate(pairs):
            until = start + pairs[i + 1][1] if i + 1 < len(pairs) else len(data)
            self.objects.setdefault(num, _Object(data[start + at : until]))

    def stream(self, o: _Object) -> bytes | None:
        """The stream's own bytes: plain or Flate. None for another packing or past the size budget."""
        if o.raw is None or self.budget <= 0:
            return None
        if b"/Filter" not in o.head:
            return o.raw
        if not re.search(rb"/Filter\s*\[?\s*/FlateDecode\s*\]?(?!\s*/\w*Decode\b)", o.head):
            return None
        try:
            out = zlib.decompressobj().decompress(o.raw, self.budget)
        except zlib.error:
            return None
        self.budget -= len(out)
        return out

    def value(self, head: bytes, key: bytes) -> bytes:
        """``/key``'s value in a dictionary: a reference followed, or the inline dictionary or array."""
        m = re.search(rb"/" + key + rb"(?![A-Za-z])", head)
        if m is None:
            return b""
        rest = head[m.end() :]
        ref = re.match(_REF, rest)
        if ref:
            o = self.objects.get(int(ref.group(1)))
            return o.head if o else b""
        rest = rest.lstrip()
        if rest.startswith(b"<<"):
            depth = 0
            for t in re.finditer(rb"<<|>>", rest):
                depth += 1 if t.group() == b"<<" else -1
                if depth == 0:
                    return rest[: t.end()]
        if rest.startswith(b"["):
            return rest[: rest.find(b"]") + 1]
        return rest.split(b"/")[0] if not rest.startswith(b"/") else b"/" + re.split(rb"[\s/<>\[\]]", rest[1:])[0]

    def refs(self, head: bytes, key: bytes) -> list[_Object]:
        """The objects ``/key`` points at: one reference or an array of them."""
        m = re.search(rb"/" + key + rb"\s*(\[[^\]]*\]|\d+\s+\d+\s+R)", head)
        if m is None:
            return []
        found = [self.objects.get(int(n)) for n in re.findall(rb"(\d+)\s+\d+\s+R", m.group(1))]
        if (
            len(found) == 1
            and found[0] is not None
            and found[0].raw is None
            and found[0].head.lstrip().startswith(b"[")
        ):
            found = [self.objects.get(int(n)) for n in re.findall(rb"(\d+)\s+\d+\s+R", found[0].head)]
        return [o for o in found if o is not None]


def _cmap(data: bytes, room: int) -> tuple[int, dict[int, str], bool]:
    """A ToUnicode map: (bytes per code, code -> text, whether it was cut at ``room`` codes)."""
    width = 1
    out: dict[int, str] = {}
    cut = len(data) > MAX_CMAP_BYTES
    data = data[:MAX_CMAP_BYTES]

    def text(h: bytes) -> str:
        return bytes.fromhex(h.decode()).decode("utf-16-be", errors="ignore")

    for block in re.findall(rb"beginbfchar(.*?)endbfchar", data, re.DOTALL):
        for src, dst in re.findall(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>", block):
            width = max(width, len(src) // 2)
            if len(out) >= room:
                return width, out, True
            out[int(src, 16)] = text(dst)
    for block in re.findall(rb"beginbfrange(.*?)endbfrange", data, re.DOTALL):
        for lo, hi, dst in re.findall(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f]*>|\[[^\]]*\])", block):
            width = max(width, len(lo) // 2)
            first, last = int(lo, 16), min(int(hi, 16), int(lo, 16) + 0xFFFF)
            if dst.startswith(b"["):
                for code, d in enumerate(re.findall(rb"<([0-9A-Fa-f]*)>", dst), first):
                    if len(out) >= room:
                        return width, out, True
                    out[code] = text(d)
                continue
            base = text(dst[1:-1])
            if not base:
                continue
            for code in range(first, last + 1):
                if len(out) >= room:
                    return width, out, True
                point = min(0x10FFFF, ord(base[-1]) + code - first)
                if not 0xD800 <= point <= 0xDFFF:  # a lone surrogate is no letter and can't be encoded
                    out[code] = base[:-1] + chr(point)
    return width, out, cut


def _string(token: bytes) -> bytes:
    if token.startswith(b"<"):
        h = re.sub(rb"\s", b"", token[1:-1])
        return bytes.fromhex((h + b"0" * (len(h) % 2)).decode())

    def one(m: re.Match[bytes]) -> bytes:
        e = m.group(1)
        if re.match(rb"[0-7]", e):
            return bytes([int(e, 8) & 0xFF])
        return b"" if e in (b"\n", b"\r", b"\r\n") else _ESCAPES.get(e, e)

    return re.sub(rb"\\([0-7]{1,3}|\r\n|.)", one, token[1:-1], flags=re.DOTALL)


def _page(f: _File, head: bytes, streams: list[_Object], out: Pdf, seen: set[int], depth: int = 0) -> str:
    """The words of one page (or of a form drawn on it); its JPEG pictures go to ``out``."""
    resources, parent = f.value(head, b"Resources"), head
    for _ in range(8):  # resources may be inherited from the page tree
        if resources:
            break
        parent = f.value(parent, b"Parent")
        resources = f.value(parent, b"Resources")
    fonts: dict[bytes, tuple[int, dict[int, str]] | None] = {}
    font_dict = f.value(resources, b"Font")
    for name, num in re.findall(rb"/([^\s/<>\[\]]+)" + _REF, font_dict):
        font = f.objects.get(int(num))
        if font is None:
            continue
        maps = f.refs(font.head, b"ToUnicode")
        data = f.stream(maps[0]) if maps and int(num) not in f.cmaps else None
        if data is not None:
            width, table, cut = _cmap(data, f.codes)
            f.codes -= len(table)
            out.lost = out.lost or cut
            f.cmaps[int(num)] = (width, table)
        if int(num) in f.cmaps:
            fonts[name] = f.cmaps[int(num)]
        elif re.search(rb"/Subtype\s*/Type0", font.head) or b"/Differences" in (
            font.head + f.value(font.head, b"Encoding")
        ):
            fonts[name] = None  # glyph numbers, or renumbered letters, with no map back
    xobjects = dict(re.findall(rb"/([^\s/<>\[\]]+)" + _REF, f.value(resources, b"XObject")))

    words: list[str] = []
    for stream in streams:
        data = f.stream(stream)
        if data is None:
            out.lost = True
            continue
        font_now: tuple[int, dict[int, str]] | None = (1, {})
        args: list[bytes] = []
        drawn, coloured, line_y, at = False, False, None, 0
        while m := _TOKEN.search(data, at):
            t, at = m.group(), m.end()
            if t[:1] in b"(<[]/" or re.fullmatch(rb"[-+.\d]+", t):
                args.append(t)
                continue
            if t == b"Tf" and len(args) >= 2:
                font_now = fonts.get(args[-2][1:], (1, {}))
            elif t in (b"Tj", b"TJ", b"'", b'"'):
                if t in (b"'", b'"'):
                    words.append("\n")
                for a in args:
                    if a[:1] in (b"(", b"<"):
                        if font_now is None:
                            out.lost = True
                            continue
                        width, table = font_now
                        raw = _string(a)
                        if not table:
                            words.append(raw.decode("cp1252", errors="replace"))
                            continue
                        codes = (int.from_bytes(raw[i : i + width]) for i in range(0, len(raw), width))
                        words.append("".join(table.get(c, "\ufffd") for c in codes))
                    elif t == b"TJ" and re.fullmatch(rb"-\d{3,}(\.\d*)?", a):
                        words.append(" ")  # a wide gap between two pieces is a space
            elif t in (b"T*", b"ET") or (t in (b"Td", b"TD") and len(args) >= 2 and float(args[-1] or 0) != 0):
                words.append("\n")
            elif t in (b"Td", b"TD"):
                words.append(_GAP)
            elif t == b"Tm" and args:
                words.append("\n" if line_y is not None and args[-1] != line_y else _GAP)
                line_y = args[-1]
            elif t in (b"c", b"v", b"y", b"l"):
                drawn = True  # a line or a curve: once painted, it is a drawing the words do not carry
            elif t in (b"rg", b"RG", b"k", b"K", b"sc", b"SC", b"scn", b"SCN"):
                coloured = len(set(args[-3:])) > 1
            elif t in (b"g", b"G"):
                coloured = False
            elif t in _PAINT or t == b"n":
                # Plain grey rectangles are page backgrounds and rules; a coloured one may be a swatch.
                if t != b"n" and (drawn or coloured):
                    out.lost = True
                drawn = False
            elif t == b"BI":  # a picture inside the stream: skipped over, its bytes are not commands
                out.lost = True
                start = data.find(b"ID", at)
                end = _INLINE_END.search(data, start + 2) if start >= 0 else None
                at = end.end() if end else len(data)
            elif t == b"Do" and args:
                num = int(xobjects.get(args[-1][1:], -1))
                x = f.objects.get(num)
                if x is not None and num not in seen:
                    seen.add(num)
                    if re.search(rb"/Subtype\s*/Form", x.head) and depth < 4:
                        inner = x.head if b"/Resources" in x.head else head
                        words.append(_page(f, inner, [x], out, seen, depth + 1))
                    elif (
                        x.raw is not None
                        and re.search(rb"/Filter\s*\[?\s*/DCTDecode", x.head)
                        and b"CMYK" not in x.head
                    ):
                        out.jpegs.append(x.raw)
                    else:
                        out.lost = True  # a picture kept in a form no picture block takes
            args = []
    text = "".join(words)
    spaced = any(" " in w for w in words)
    return text.replace(_GAP, "" if spaced else " ")


def read(data: bytes) -> Pdf:
    """The words and JPEG pictures of a PDF. Never raises: an unreadable file is an empty, ``lost`` result."""
    out = Pdf()
    try:
        if re.search(rb"/Encrypt" + _REF, data):
            return Pdf(lost=True)
        f = _File(data)
        seen: set[int] = set()
        pages = []
        for o in f.objects.values():
            if _PAGE.search(o.head):
                pages.append(_page(f, o.head, f.refs(o.head, b"Contents"), out, seen))
        text = "\n\n".join(pages)
    except (ValueError, TypeError, RecursionError, OverflowError):
        return Pdf(lost=True)
    text = re.sub(r"[ \t]+", " ", text.replace("\x00", ""))
    text = re.sub(r" ?\n[ \n]*", "\n", text).strip()
    readable = sum(c.isprintable() and c != "\ufffd" for c in text.replace("\n", " "))
    if text and readable < 0.85 * len(text):
        text, out.lost = "", True  # a font whose letters can't be told: garbage is worse than nothing
    out.text = text
    out.lost = out.lost or not (out.text or out.jpegs)
    return out

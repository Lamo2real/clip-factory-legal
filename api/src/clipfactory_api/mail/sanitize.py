"""The writer's body, cleaned (docs/CONTRACTS.md §112). The web editor sends simple rich text; the server never trusts it.

Only these tags survive: ``p br b strong i em a ul ol li h2``. An ``a`` keeps only an ``https`` address (no ``javascript:``,
no ``http:``, no ``mailto:``); every other attribute is dropped. ``script`` and ``style`` lose their content too.
Everything else keeps its text. Text is escaped and every tag is closed, so the result is safe to drop into the email's
template and to show in a sandboxed preview. ``to_text`` makes the plain-text part from the cleaned HTML.
"""

from __future__ import annotations

import re
from html import escape, unescape
from html.parser import HTMLParser
from urllib.parse import urlsplit

ALLOWED = {"p", "br", "b", "strong", "i", "em", "a", "ul", "ol", "li", "h2"}
VOID = {"br"}
DROP_WITH_CONTENT = {"script", "style", "head", "title", "iframe", "object", "template"}
MAX_BODY = 100_000
MAX_HREF = 2000
_NORMAL = {"b": "strong", "i": "em"}


def clean_href(value: str | None) -> str | None:
    href = unescape(value or "").strip()
    if not href or len(href) > MAX_HREF or any(c in href for c in "\r\n\t\x00 "):
        return None
    parts = urlsplit(href)
    if parts.scheme.lower() != "https" or not parts.netloc or "@" in parts.netloc:
        return None
    return href


class _Cleaner(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.stack: list[str] = []
        self.skip = 0  # inside script, style and friends

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in DROP_WITH_CONTENT:
            self.skip += 1
            return
        if self.skip or tag not in ALLOWED:
            return
        tag = _NORMAL.get(tag, tag)
        if tag in VOID:
            self.out.append("<br>")
            return
        if tag == "a":
            href = clean_href(dict(attrs).get("href"))
            if href is None:
                return  # a link with no good address is only its text
            self.out.append(f'<a href="{escape(href, quote=True)}">')
        else:
            self.out.append(f"<{tag}>")
        self.stack.append(tag)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in VOID:
            self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag: str) -> None:
        if tag in DROP_WITH_CONTENT:
            self.skip = max(0, self.skip - 1)
            return
        if self.skip:
            return
        tag = _NORMAL.get(tag, tag)
        if tag not in ALLOWED or tag in VOID or tag not in self.stack:
            return
        while self.stack:  # closes anything left open inside it, so tags always nest
            top = self.stack.pop()
            self.out.append(f"</{top}>")
            if top == tag:
                break

    def handle_data(self, data: str) -> None:
        if not self.skip:
            self.out.append(escape(data, quote=False))

    def finish(self) -> str:
        self.close()
        while self.stack:
            self.out.append(f"</{self.stack.pop()}>")
        return "".join(self.out)


def clean(html: str) -> str:
    """The cleaned body, or an empty string when nothing readable is left. Raises ``ValueError`` when it is too long."""
    if len(html) > MAX_BODY:
        raise ValueError("too long")
    cleaner = _Cleaner()
    cleaner.feed(html)
    result = cleaner.finish().strip()
    return result if to_text(result).strip() else ""


def to_text(clean_html: str) -> str:
    """The plain-text part: paragraphs and list items on their own lines, links as ``text (address)``."""
    text = re.sub(
        r"<a href=\"([^\"]*)\">(.*?)</a>", lambda m: f"{m.group(2)} ({unescape(m.group(1))})", clean_html, flags=re.S
    )
    text = text.replace("<br>", "\n").replace("<li>", "- ")
    text = re.sub(r"</(p|h2)>", "\n\n", text)
    text = re.sub(r"</(li|ul|ol)>", "\n", text)
    text = unescape(re.sub(r"<[^>]+>", "", text))
    text = re.sub(r"[ \t]+\n", "\n", text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()

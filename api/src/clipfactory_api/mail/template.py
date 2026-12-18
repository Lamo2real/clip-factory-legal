"""The marketing email's HTML and plain text (docs/CONTRACTS.md §111).

Table layout, inline styles, no CSS variables, no images, no web fonts, so every mail app shows it the same. The colours
come from ``theme.py`` (generated from the app's tokens). The footer is always there: why the person gets the email,
a one-tap unsubscribe link, and the owner's postal address (a legal requirement of marketing email). The body is the
writer's cleaned HTML (``sanitize.clean``).
"""

from __future__ import annotations

from html import escape

from . import sanitize, theme

REASON = "You get this because you signed up to Clip Factory, which is free in return for these emails."
_SERIF = "Georgia,'Times New Roman',serif"
_SANS = "Arial,Helvetica,sans-serif"

_TAG_STYLES = {
    "<p>": f'<p style="margin:0 0 16px 0;font-family:{_SANS};font-size:17px;line-height:26px;color:{theme.INK};">',
    "<h2>": f'<h2 style="margin:8px 0 12px 0;font-family:{_SERIF};font-size:26px;line-height:32px;font-weight:normal;color:{theme.INK};">',
    "<ul>": '<ul style="margin:0 0 16px 0;padding:0 0 0 22px;">',
    "<ol>": '<ol style="margin:0 0 16px 0;padding:0 0 0 22px;">',
    "<li>": f'<li style="margin:0 0 6px 0;font-family:{_SANS};font-size:17px;line-height:26px;color:{theme.INK};">',
}


def style_body(clean_html: str) -> str:
    """Gives each cleaned tag its inline style. Text outside any block (a writer who typed no paragraphs) becomes one."""
    html = clean_html
    if not html.lstrip().startswith(("<p>", "<h2>", "<ul>", "<ol>")):
        html = f"<p>{html}</p>"
    for tag, styled in _TAG_STYLES.items():
        html = html.replace(tag, styled)
    return html.replace("<a href=", f'<a style="color:{theme.INK};text-decoration:underline;" href=')


def _footer(unsub_url: str, address: str, from_name: str) -> str:
    place = "<br>".join(escape(line) for line in address.splitlines() if line.strip())
    return f"""<tr><td style="padding:8px 32px 0 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid {theme.MUTED};font-size:0;line-height:0;height:1px;">&nbsp;</td></tr></table></td></tr>
<tr><td style="padding:20px 32px 6px 32px;font-family:{_SANS};font-size:14px;line-height:21px;color:{theme.MUTED};">{escape(REASON)}</td></tr>
<tr><td style="padding:6px 32px 6px 32px;font-family:{_SANS};font-size:16px;line-height:24px;"><a href="{escape(unsub_url, quote=True)}" style="color:{theme.INK};font-weight:bold;text-decoration:underline;">Unsubscribe in one tap</a></td></tr>
<tr><td style="padding:6px 32px 36px 32px;font-family:{_SANS};font-size:13px;line-height:19px;color:{theme.MUTED};">{escape(from_name)}<br>{place}</td></tr>"""


def render(
    *, subject: str, body_html: str, unsub_url: str, address: str, from_name: str = "Clip Factory"
) -> tuple[str, str]:
    """``(html, text)``. ``body_html`` must already be clean; ``unsub_url`` is the page with the one big button."""
    plain = sanitize.to_text(body_html)
    preheader = " ".join(plain.split())[:110]
    html = f"""<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>{escape(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:{theme.BG};" bgcolor="{theme.BG}">
<div style="display:none;max-height:0;overflow:hidden;color:{theme.BG};">{escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{theme.BG}" style="background-color:{theme.BG};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{theme.CARD}" style="max-width:600px;background-color:{theme.CARD};border-radius:28px;">
<tr><td align="left" style="padding:36px 32px 12px 32px;font-family:{_SERIF};font-size:22px;line-height:28px;color:{theme.INK};">Clip Factory</td></tr>
<tr><td align="left" style="padding:12px 32px 24px 32px;">{style_body(body_html)}</td></tr>
{_footer(unsub_url, address, from_name)}
</table>
</td></tr></table>
</body></html>"""
    text = f"{plain}\n\n--\n{REASON}\nUnsubscribe in one tap: {unsub_url}\n\n{from_name}\n{address.strip()}\n"
    return html, text

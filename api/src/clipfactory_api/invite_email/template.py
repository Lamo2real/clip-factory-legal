"""The invite email's HTML (CONTRACTS §109).

Cognito sends the message as HTML only, so everything a person needs is real text: the greeting, the code, and the
raw link under the button. No images and no web fonts, so nothing is blocked by a mail app. The button is a bulletproof
one with an Outlook (VML) fallback. Colours come from ``mail/theme.py`` (generated from the app's tokens, never typed
here), so a new look in the app reaches every email.
"""

from __future__ import annotations

from html import escape
from urllib.parse import quote

from ..mail import theme

GREEN = theme.CARD
GREEN_DEEP = theme.BG
BONE = theme.INK
VERMILION = theme.ACCENT
MUTED = theme.MUTED

INVITE_SUBJECT = "Welcome to Clip Factory"
RESET_SUBJECT = "Your Clip Factory code"
NEW_CODE_SUBJECT = "Your new Clip Factory password"
SIGNUP_SUBJECT = "Your Clip Factory sign-up code"

_SERIF = "Georgia,'Times New Roman',serif"
_SANS = "Arial,Helvetica,sans-serif"
_MONO = "'Courier New',Courier,monospace"


def first_name(name: str) -> str:
    """The first word of a name, or an empty string. Newlines are dropped so it is safe in a subject too."""
    parts = " ".join(name.split()).split(" ")
    return parts[0] if parts and parts[0] else ""


def welcome_link(app_url: str, email: str, code_placeholder: str) -> str:
    """The link in the button. Email and code ride in the fragment (after #), which never reaches a server."""
    return f"{app_url.rstrip('/')}/welcome#e={quote(email, safe='')}&c={code_placeholder}"


def _button(href: str, label: str) -> str:
    safe = escape(href, quote=True)
    return (
        "<!--[if mso]>"
        f'<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="{safe}" '
        'style="height:64px;v-text-anchor:middle;width:340px;" arcsize="50%" '
        f'stroke="f" fillcolor="{VERMILION}"><w:anchorlock/>'
        f'<center style="color:#ffffff;font-family:{_SANS};font-size:22px;font-weight:bold;">{label}</center>'
        "</v:roundrect><![endif]-->"
        "<!--[if !mso]><!-->"
        f'<a href="{safe}" target="_blank" '
        f'style="display:inline-block;background-color:{VERMILION};color:#ffffff;font-family:{_SANS};'
        "font-size:22px;font-weight:bold;line-height:64px;height:64px;min-width:300px;padding:0 36px;"
        f'border-radius:32px;text-align:center;text-decoration:none;">{label}</a>'
        "<!--<![endif]-->"
    )


def render_invite(
    *, name: str, email: str, app_url: str, code_placeholder: str, username_placeholder: str, kind: str = "invite"
) -> str:
    """The whole invite page. The two placeholders are Cognito's ({####} and {username}); it swaps them on send."""
    hello = escape(first_name(name)) or "there"
    link = welcome_link(app_url, email, code_placeholder)
    shown_link = escape(link, quote=False)
    button = _button(link, "Open Clip Factory")
    reset = kind == "reset"
    subject = NEW_CODE_SUBJECT if reset else INVITE_SUBJECT
    headline = "Here is your new secret code." if reset else "You are invited to Clip Factory."
    return f"""<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<title>{subject}</title>
</head>
<body style="margin:0;padding:0;background-color:{GREEN_DEEP};" bgcolor="{GREEN_DEEP}">
<!-- {username_placeholder} -->
<div style="display:none;max-height:0;overflow:hidden;color:{GREEN_DEEP};">One tap and you are in.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{GREEN_DEEP}" style="background-color:{GREEN_DEEP};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{GREEN}" style="max-width:600px;background-color:{GREEN};border-radius:28px;">
<tr><td align="center" style="padding:44px 24px 8px 24px;font-family:{_SERIF};font-size:34px;line-height:40px;color:{BONE};">Hi {hello}</td></tr>
<tr><td align="center" style="padding:4px 24px 28px 24px;font-family:{_SANS};font-size:19px;line-height:26px;color:{BONE};">{headline}</td></tr>
<tr><td align="center" style="padding:0 24px 12px 24px;">{button}</td></tr>
<tr><td align="center" style="padding:36px 24px 6px 24px;font-family:{_SANS};font-size:15px;line-height:20px;color:{MUTED};">Your secret code</td></tr>
<tr><td align="center" style="padding:0 24px 8px 24px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="{BONE}" style="background-color:{BONE};border-radius:16px;padding:14px 22px;font-family:{_MONO};font-size:26px;line-height:32px;font-weight:bold;letter-spacing:2px;color:{GREEN};">{code_placeholder}</td></tr></table>
</td></tr>
<tr><td align="center" style="padding:8px 28px 28px 28px;font-family:{_SANS};font-size:15px;line-height:21px;color:{MUTED};">The button fills it in for you. If not, copy it.</td></tr>
<tr><td align="center" style="padding:0 28px 8px 28px;font-family:{_SANS};font-size:13px;line-height:19px;color:{MUTED};">Or open this link:<br><a href="{escape(link, quote=True)}" style="color:{BONE};word-break:break-all;">{shown_link}</a></td></tr>
<tr><td align="center" style="padding:24px 28px 40px 28px;font-family:{_SANS};font-size:14px;line-height:20px;color:{MUTED};">This works for 7 days.<br>Did not expect this? Just ignore it.</td></tr>
</table>
</td></tr></table>
</body></html>"""


def render_code(
    *,
    code_placeholder: str,
    app_url: str,
    subject: str = RESET_SUBJECT,
    title: str = "Your code",
    note: str = "Type it in Clip Factory to choose a new password.",
) -> str:
    """A code email (forgot password, finishing a sign-up): the code big, and one button to the app."""
    button = _button(app_url.rstrip("/") + "/", "Open Clip Factory")
    return f"""<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>{escape(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:{GREEN_DEEP};" bgcolor="{GREEN_DEEP}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{GREEN_DEEP}" style="background-color:{GREEN_DEEP};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{GREEN}" style="max-width:600px;background-color:{GREEN};border-radius:28px;">
<tr><td align="center" style="padding:44px 24px 8px 24px;font-family:{_SERIF};font-size:30px;line-height:36px;color:{BONE};">{escape(title)}</td></tr>
<tr><td align="center" style="padding:12px 24px 8px 24px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="{BONE}" style="background-color:{BONE};border-radius:16px;padding:14px 22px;font-family:{_MONO};font-size:30px;line-height:36px;font-weight:bold;letter-spacing:4px;color:{GREEN};">{code_placeholder}</td></tr></table>
</td></tr>
<tr><td align="center" style="padding:8px 28px 24px 28px;font-family:{_SANS};font-size:15px;line-height:21px;color:{MUTED};">{escape(note)}</td></tr>
<tr><td align="center" style="padding:0 24px 12px 24px;">{button}</td></tr>
<tr><td align="center" style="padding:24px 28px 40px 28px;font-family:{_SANS};font-size:14px;line-height:20px;color:{MUTED};">Did not ask for it? Just ignore this email.</td></tr>
</table>
</td></tr></table>
</body></html>"""

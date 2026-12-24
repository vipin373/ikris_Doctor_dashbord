"""Reads bounce notices ("Delivery Status Notification (Failure)") from the sending mailbox over IMAP.

Gmail / Google Workspace send a bounce back to the sending address when a doctor's mailbox does not
exist or refuses mail. The app logs in with the same SMTP user and app password (read-only: messages
are fetched with BODY.PEEK, so nothing is marked read, moved or deleted).
"""

from __future__ import annotations

import email
import imaplib
import os
import re
from datetime import date, timedelta
from email.message import Message
from email.utils import parsedate_to_datetime

from ..core.config import get_settings

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")


class BounceScanError(Exception):
    pass


def imap_host() -> str:
    explicit = os.environ.get("IMAP_HOST", "").strip()
    if explicit:
        return explicit
    smtp = get_settings().smtp_host.lower()
    if "gmail" in smtp or "google" in smtp:
        return "imap.gmail.com"
    raise BounceScanError("Set IMAP_HOST to read bounces from this mail server.")


def _addr(value: str | None) -> str | None:
    m = EMAIL_RE.search(value or "")
    return m.group(0).strip().lower() if m else None


def _headers_part(part: Message) -> Message | None:
    payload = part.get_payload()
    if isinstance(payload, list) and payload:
        return payload[0]
    if isinstance(payload, str):
        return email.message_from_string(payload)
    raw = part.get_payload(decode=True)
    return email.message_from_bytes(raw) if raw else None


def parse_bounce(msg: Message) -> list[dict]:
    """One entry per failed recipient: email, permanent (5.x.x / action failed), status, reason, original Message-ID."""
    sender = (msg.get("From") or "").lower()
    subject = (msg.get("Subject") or "")
    if not ("mailer-daemon" in sender or "postmaster" in sender or msg.get_content_type() == "multipart/report"):
        return []
    blocks: list[dict] = []
    original_id = None
    for part in msg.walk():
        ct = part.get_content_type()
        if ct == "message/delivery-status":
            payload = part.get_payload()
            items = payload if isinstance(payload, list) else [email.message_from_string(str(payload))]
            for blk in items:
                rcpt = _addr(blk.get("Final-Recipient") or blk.get("Original-Recipient"))
                if rcpt:
                    blocks.append({"email": rcpt, "status": (blk.get("Status") or "").strip(),
                                   "action": (blk.get("Action") or "").strip().lower(),
                                   "reason": re.sub(r"\s+", " ", blk.get("Diagnostic-Code") or "").strip()[:300]})
        elif ct in ("message/rfc822", "text/rfc822-headers") and original_id is None:
            inner = _headers_part(part)
            if inner is not None and inner.get("Message-ID"):
                original_id = inner.get("Message-ID").strip()
    if not blocks:   # no DSN part: fall back to the X-Failed-Recipients header
        for a in (msg.get("X-Failed-Recipients") or "").split(","):
            if _addr(a):
                blocks.append({"email": _addr(a), "status": "", "action": "failed", "reason": subject[:300]})
    try:
        when = parsedate_to_datetime(msg.get("Date")).isoformat() if msg.get("Date") else None
    except (TypeError, ValueError):
        when = None
    out = []
    for b in blocks:
        permanent = b["status"].startswith("5") or (b["action"] == "failed" and not b["status"].startswith("4"))
        out.append({**b, "permanent": permanent, "original_message_id": original_id, "bounced_at": when})
    return out


def scan(days: int = 3, limit: int = 400) -> list[dict]:
    """Bounce entries from the last `days` days, newest last. Read-only."""
    s = get_settings()
    if not s.smtp_user or not s.smtp_password:
        raise BounceScanError("SMTP_USER / SMTP_PASSWORD are not set.")
    since = (date.today() - timedelta(days=days)).strftime("%d-%b-%Y")
    try:
        box = imaplib.IMAP4_SSL(imap_host(), 993, timeout=25)
    except OSError as exc:
        raise BounceScanError(f"Could not reach the mail server for bounces: {exc}") from exc
    try:
        try:
            box.login(s.smtp_user, s.smtp_password)
        except imaplib.IMAP4.error as exc:
            raise BounceScanError("The mailbox refused the login for reading bounces. Check that IMAP is on for "
                                  f"{s.smtp_user} (Gmail settings → Forwarding and POP/IMAP).") from exc
        box.select("INBOX", readonly=True)
        ids: list[bytes] = []
        for who in ("mailer-daemon", "postmaster"):
            typ, data = box.search(None, "SINCE", since, "FROM", who)
            if typ == "OK" and data and data[0]:
                ids += data[0].split()
        out: list[dict] = []
        for num in sorted(set(ids), key=int)[-limit:]:
            typ, data = box.fetch(num, "(BODY.PEEK[])")
            if typ != "OK" or not data or not isinstance(data[0], tuple):
                continue
            out += parse_bounce(email.message_from_bytes(data[0][1]))
        return out
    finally:
        try:
            box.logout()
        except Exception:  # noqa: BLE001
            pass


def short_reason(e: dict) -> str:
    st, why = e.get("status") or "", (e.get("reason") or "").lower()
    if st.startswith("5.2.2") or "full" in why or "out of storage" in why:
        return "Recipient inbox full"
    if st.startswith(("5.1.2", "5.1.10")) or "dns" in why or "domain" in why:
        return "Domain not found (wrong spelling?)"
    if st.startswith("5.1.1") or "does not exist" in why or "not found" in why or "unknown" in why:
        return "Address not found"
    return "Rejected by the doctor's mail server"


def bounce_note(e: dict) -> str:
    """Same format as the sheet's Error column: BOUNCED: <email> (dd/mm/yyyy) – <reason>."""
    from datetime import datetime, timezone
    try:   # India date (the mail server stamps its own time zone)
        d = datetime.fromisoformat(e.get("bounced_at") or "").astimezone(timezone(timedelta(hours=5, minutes=30))).strftime("%d/%m/%Y")
    except (TypeError, ValueError):
        d = date.today().strftime("%d/%m/%Y")
    return f"BOUNCED: {e['email']} ({d}) – {short_reason(e)}"

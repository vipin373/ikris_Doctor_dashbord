from email.message import EmailMessage
import email

from app.services.bounce_service import parse_bounce

GMAIL_BOUNCE = b"""From: Mail Delivery Subsystem <mailer-daemon@googlemail.com>
To: medicine.access@ikrispharmanetwork.com
Subject: Delivery Status Notification (Failure)
Date: Thu, 24 Dec 2026 06:50:00 +0000
X-Failed-Recipients: wrong.doc@gmail.com
MIME-Version: 1.0
Content-Type: multipart/report; boundary="b1"; report-type=delivery-status

--b1
Content-Type: text/plain

Address not found

--b1
Content-Type: message/delivery-status

Reporting-MTA: dns; googlemail.com

Final-Recipient: rfc822; wrong.doc@gmail.com
Action: failed
Status: 5.1.1
Diagnostic-Code: smtp; 550-5.1.1 The email account that you tried to reach does not exist.

--b1
Content-Type: text/rfc822-headers

Message-ID: <179809378630.8.6658@ikrispharmanetwork.com>
Subject: LIFYORLI

--b1--
"""


def test_gmail_permanent_bounce():
    out = parse_bounce(email.message_from_bytes(GMAIL_BOUNCE))
    assert len(out) == 1
    b = out[0]
    assert b["email"] == "wrong.doc@gmail.com" and b["permanent"] and b["status"] == "5.1.1"
    assert b["original_message_id"] == "<179809378630.8.6658@ikrispharmanetwork.com>"
    assert "does not exist" in b["reason"]


def test_delay_is_not_permanent():
    raw = GMAIL_BOUNCE.replace(b"Action: failed", b"Action: delayed").replace(b"Status: 5.1.1", b"Status: 4.4.1")
    out = parse_bounce(email.message_from_bytes(raw))
    assert out and not out[0]["permanent"]


def test_ordinary_mail_is_ignored():
    m = EmailMessage()
    m["From"] = "doctor@hospital.org"
    m["Subject"] = "Re: LIFYORLI"
    m.set_content("Thanks")
    assert parse_bounce(m) == []


def test_bounce_note_matches_sheet_format():
    from app.services.bounce_service import bounce_note
    out = parse_bounce(email.message_from_bytes(GMAIL_BOUNCE))[0]
    assert bounce_note(out) == "BOUNCED: wrong.doc@gmail.com (24/12/2026) – Address not found"


def test_bounced_or_invalid_email_is_blocked():
    from app.services.message_render import email_blocked
    assert email_blocked("Invalid") and email_blocked("BOUNCED: x@y.com (13/10/2026) – Address not found | wrong email id")
    assert not email_blocked("Email Valid") and not email_blocked(None) and not email_blocked("")


def test_any_error_note_blocks_sending():
    from app.services.message_render import email_send_blocked
    assert email_send_blocked("Email Valid") and email_send_blocked("BOUNCED: x") and not email_send_blocked("  ")

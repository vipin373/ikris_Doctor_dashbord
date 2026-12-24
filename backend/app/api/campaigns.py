"""Campaigns (single + bulk), message review/approval, sending, logs, analytics, provider webhooks."""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from ..core.config import get_settings
from ..core.security import CurrentUser, get_current_user, require_admin
from ..core.supabase import PostgREST, SupabaseError
from ..services import campaign_service as cs
from ..services import whatsapp_service
from ..services.audit import audit
from ..services.message_render import looks_like_html, plain_to_html

router = APIRouter(tags=["campaigns"])


class CampaignIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    mode: Literal["SINGLE", "BULK"]
    objective: str | None = Field(None, max_length=500)
    channel: Literal["WHATSAPP", "EMAIL", "BOTH"]
    message_method: Literal["TEMPLATE", "AI", "MANUAL"]
    drug_mode: Literal["AUTO", "MANUAL"] = "AUTO"
    drug_id: str | None = None
    template_id: str | None = None
    doctor_ids: list[str] = Field(min_length=1, max_length=5000)
    upload_rows: dict[str, dict] | None = None
    regulator: Literal["FDA", "EMA", "PMDA"] = "FDA"
    # Auto KOL template: the message text is built from the drug record in the app and passed at generate time
    # (manual body), so a bulk campaign may use it. Messages still need approval before sending.
    auto_template: bool = False


@router.post("/api/campaigns")
async def create_campaign(body: CampaignIn, request: Request, user: CurrentUser = Depends(get_current_user)):
    if body.mode == "SINGLE" and len(body.doctor_ids) != 1:
        raise HTTPException(400, "A single message goes to exactly one doctor.")
    if body.mode == "BULK" and body.message_method == "MANUAL" and not body.auto_template:
        raise HTTPException(400, "Bulk campaigns use a template or AI.")
    if body.auto_template and (body.message_method != "MANUAL" or not body.drug_id):
        raise HTTPException(400, "The auto template needs one selected drug.")
    data = body.model_dump(exclude={"auto_template"})
    if body.drug_mode == "AUTO":
        data["drug_id"] = None
    result = await cs.create_campaign(user.db(), user, data)
    await audit("Campaign created", user, "campaigns", result["campaign"]["id"],
                {"mode": body.mode, "channel": body.channel, "method": body.message_method, **result["counts"]}, request)
    return result


@router.get("/api/campaigns")
async def list_campaigns(user: CurrentUser = Depends(get_current_user), limit: int = Query(30, ge=1, le=100),
                         regulator: Literal["FDA", "EMA", "PMDA"] | None = None):
    p = [("select", "*"), ("order", "created_at.desc"), ("limit", str(limit))]
    if regulator:
        p.append(("regulator", f"eq.{regulator}"))
    rows, _ = await user.db().select("campaigns", p)
    return rows


@router.get("/api/campaigns/{campaign_id}")
async def get_campaign(campaign_id: str, user: CurrentUser = Depends(get_current_user)):
    db = user.db()
    rows, _ = await db.select("campaigns", {"id": f"eq.{campaign_id}", "select": "*"})
    if not rows:
        raise HTTPException(404, "Campaign not found")
    cds = await db.select_all("campaign_doctors", [
        ("campaign_id", f"eq.{campaign_id}"), ("order", "id.asc"),
        ("select", "id,doctor_id,department,drug_id,match_reason,status,skip_reason,"
                   "doctor:doctors(doctor_name,specialty,sub_department,institute,must_see),drug:fda_drugs(drug_name,fda_status,therapeutic_area)")])
    msgs = await db.select_all("generated_messages", [
        ("campaign_id", f"eq.{campaign_id}"), ("order", "created_at.asc"),
        ("select", "id,campaign_doctor_id,doctor_id,drug_id,channel,method,template_id,template_version,subject,body,"
                   "status,issues,approved_at,updated_at")])
    logs = await db.select_all("message_logs", [
        ("campaign_id", f"eq.{campaign_id}"), ("order", "id.desc"),
        ("select", "id,generated_message_id,channel,status,error,provider_message_id,sent_at,delivered_at,read_at,failed_at")])
    latest: dict[str, dict] = {}
    for lg in logs:
        latest.setdefault(lg["generated_message_id"], lg)
    for m in msgs:
        m["delivery"] = latest.get(m["id"])
    counts = {s: sum(1 for m in msgs if m["status"] == s) for s in ("DRAFT", "NEEDS_REVIEW", "APPROVED", "REJECTED", "SENT", "FAILED")}
    return {"campaign": rows[0], "doctors": cds, "messages": msgs, "counts": counts,
            "pending": sum(1 for c in cds if c["status"] == "PENDING")}


class GenerateIn(BaseModel):
    limit: int = Field(10, ge=1, le=200)
    manual_subject: str | None = Field(None, max_length=300)
    manual_body: str | None = Field(None, max_length=20000)


@router.post("/api/campaigns/{campaign_id}/generate")
async def generate(campaign_id: str, body: GenerateIn, user: CurrentUser = Depends(get_current_user)):
    manual = {"subject": body.manual_subject, "body": body.manual_body} if body.manual_body is not None else None
    return await cs.generate(user.db(), user, campaign_id, limit=body.limit, manual=manual)


class ApproveIn(BaseModel):
    message_ids: list[str] = Field(min_length=1, max_length=5000)
    action: Literal["APPROVE", "REJECT"]


@router.post("/api/campaigns/{campaign_id}/approve")
async def approve(campaign_id: str, body: ApproveIn, request: Request, user: CurrentUser = Depends(get_current_user)):
    db = user.db()
    ids = list(dict.fromkeys(body.message_ids))
    changed = 0
    for i in range(0, len(ids), 150):
        chunk = ids[i:i + 150]
        if body.action == "APPROVE":
            rows = await db.update("generated_messages", [
                ("campaign_id", f"eq.{campaign_id}"), ("id", f"in.({','.join(chunk)})"), ("status", "in.(DRAFT,FAILED,REJECTED)")],
                {"status": "APPROVED", "approved_by": user.id, "approved_at": cs.now_iso()}, returning="id")
        else:
            rows = await db.update("generated_messages", [
                ("campaign_id", f"eq.{campaign_id}"), ("id", f"in.({','.join(chunk)})"),
                ("status", "in.(DRAFT,NEEDS_REVIEW,APPROVED,FAILED)")],
                {"status": "REJECTED", "approved_by": None, "approved_at": None}, returning="id")
        changed += len(rows)
    await audit(f"Messages {body.action.lower()}d", user, "campaigns", campaign_id, {"count": changed}, request)
    skipped = len(ids) - changed
    return {"changed": changed, "skipped": skipped,
            "note": "Messages that need review must be edited before they can be approved." if skipped and body.action == "APPROVE" else None}


class SendIn(BaseModel):
    confirm: bool
    message_ids: list[str] | None = Field(None, max_length=5000)
    limit: int = Field(20, ge=1, le=100)


@router.get("/api/campaigns/{campaign_id}/send-summary")
async def send_summary(campaign_id: str, user: CurrentUser = Depends(get_current_user)):
    rows = await user.db().select_all("generated_messages", [("campaign_id", f"eq.{campaign_id}"), ("status", "eq.APPROVED"),
                                                             ("select", "id,channel")])
    wa = sum(1 for r in rows if r["channel"] == "WHATSAPP")
    s = get_settings()
    return {"whatsapp": wa, "email": len(rows) - wa, "total": len(rows),
            "whatsapp_configured": s.whatsapp_configured, "email_configured": not s.missing_email_config,
            "email_missing": s.missing_email_config}


@router.post("/api/campaigns/{campaign_id}/send")
async def send(campaign_id: str, body: SendIn, request: Request, user: CurrentUser = Depends(get_current_user)):
    """Sends approved messages, a batch at a time (call again while 'remaining' > 0)."""
    if not body.confirm:
        raise HTTPException(400, "Confirm sending first.")
    db = user.db()
    started = time.monotonic()
    params = [("campaign_id", f"eq.{campaign_id}"), ("status", "eq.APPROVED"), ("select", "id"), ("order", "created_at.asc")]
    if body.message_ids:
        params.append(("id", f"in.({','.join(body.message_ids[:500])})"))
    pending = await db.select_all("generated_messages", params)
    await db.update("campaigns", [("id", f"eq.{campaign_id}")], {"status": "SENDING"})
    results = []
    for m in pending[:body.limit]:
        if time.monotonic() - started > 45:
            break
        results.append(await cs.send_one(db, user, m["id"]))
    remaining = len(pending) - len(results)
    if remaining == 0:
        left = await db.select_all("generated_messages", [("campaign_id", f"eq.{campaign_id}"),
                                                          ("status", "in.(DRAFT,NEEDS_REVIEW,APPROVED)"), ("select", "id")])
        await db.update("campaigns", [("id", f"eq.{campaign_id}")], {"status": "REVIEW" if left else "COMPLETED"})
    sent = sum(1 for r in results if r["status"] == "SENT")
    await audit("Messages sent", user, "campaigns", campaign_id,
                {"sent": sent, "failed": sum(1 for r in results if r["status"] == "FAILED"), "attempted": len(results)}, request)
    return {"results": results, "sent": sent, "remaining": remaining}


# ------------------------------------------------------------------ single messages
class MessageEdit(BaseModel):
    subject: str | None = Field(None, max_length=300)
    body: str = Field(min_length=1, max_length=20000)


async def _message(db, message_id: str) -> dict:
    rows, _ = await db.select("generated_messages", {"id": f"eq.{message_id}", "select": "*"})
    if not rows:
        raise HTTPException(404, "Message not found")
    return rows[0]


@router.put("/api/messages/{message_id}")
async def edit_message(message_id: str, body: MessageEdit, user: CurrentUser = Depends(get_current_user)):
    db = user.db()
    m = await _message(db, message_id)
    if m["status"] == "SENT":
        raise HTTPException(400, "Sent messages cannot be edited.")
    text = body.body
    if m["channel"] == "EMAIL" and not looks_like_html(text):
        text = plain_to_html(text)
    issues = cs.recheck_edit(m["channel"], body.subject, text)
    keep = [i for i in (m.get("issues") or []) if i.get("level") == "warn"]
    rows = await db.update("generated_messages", [("id", f"eq.{message_id}")], {
        "subject": body.subject if m["channel"] == "EMAIL" else None, "body": text,
        "issues": keep + issues, "status": "NEEDS_REVIEW" if cs.blocking(issues) else "DRAFT",
        "approved_by": None, "approved_at": None}, returning="*")
    return rows[0]


class RegenerateIn(BaseModel):
    manual_subject: str | None = None
    manual_body: str | None = None


@router.post("/api/messages/{message_id}/regenerate")
async def regenerate(message_id: str, body: RegenerateIn | None = None, user: CurrentUser = Depends(get_current_user)):
    db = user.db()
    m = await _message(db, message_id)
    if m["status"] == "SENT":
        raise HTTPException(400, "Sent messages cannot be regenerated.")
    manual = {"subject": body.manual_subject, "body": body.manual_body} if body and body.manual_body is not None else None
    return await cs.regenerate(db, user, m, manual)


class SendOneIn(BaseModel):
    message_id: str


@router.post("/api/whatsapp/send")
async def whatsapp_send(body: SendOneIn, request: Request, user: CurrentUser = Depends(get_current_user)):
    m = await _message(user.db(), body.message_id)
    if m["channel"] != "WHATSAPP":
        raise HTTPException(400, "This is not a WhatsApp message.")
    res = await cs.send_one(user.db(), user, body.message_id)
    await audit("WhatsApp sent" if res["status"] == "SENT" else "WhatsApp send failed", user, "generated_messages",
                body.message_id, {"status": res["status"], "error": res.get("error")}, request)
    return res


@router.post("/api/email/send")
async def email_send(body: SendOneIn, request: Request, user: CurrentUser = Depends(get_current_user)):
    m = await _message(user.db(), body.message_id)
    if m["channel"] != "EMAIL":
        raise HTTPException(400, "This is not an email message.")
    res = await cs.send_one(user.db(), user, body.message_id)
    await audit("Email sent" if res["status"] == "SENT" else "Email send failed", user, "generated_messages",
                body.message_id, {"status": res["status"], "error": res.get("error")}, request)
    return res


@router.post("/api/email/test")
async def email_test(request: Request, user: CurrentUser = Depends(require_admin)):
    """Admin only: sends one test email to the signed-in admin's own address to check the SMTP settings.
    Never goes to a doctor."""
    from ..services import email_service
    from ..services.whatsapp_service import ProviderNotConfigured
    s = get_settings()
    try:
        res = await email_service.send_email(
            user.email, "Ikris Doctor Connect – test email",
            f"<p>This is a test email from Ikris Doctor Connect.</p><p>Sent from <b>{s.smtp_user}</b> via {s.smtp_host}. "
            "If you can read this, email sending works.</p>",
            f"This is a test email from Ikris Doctor Connect, sent from {s.smtp_user} via {s.smtp_host}.")
    except ProviderNotConfigured as exc:
        raise HTTPException(400, str(exc))
    await audit("Test email sent" if res.ok else "Test email failed", user, "email", None,
                {"to": user.email, "error": res.error}, request)
    return {"ok": res.ok, "to": user.email, "from": s.email_from, "error": res.error}


class BounceIn(BaseModel):
    days: int = Field(3, ge=1, le=30)
    apply: bool = False


def _in(values: list[str]) -> str:
    return "in.(" + ",".join('"' + v.replace('"', "") + '"' for v in values) + ")"


@router.post("/api/email/bounces")
async def email_bounces(body: BounceIn, request: Request, user: CurrentUser = Depends(require_admin)):
    """Admin only. Reads bounce notices from the sending mailbox (read-only). With apply: the doctors whose email
    bounced permanently get Error = "BOUNCED: <email> (<date>) – <reason>" (the sheet's Error column format), and the sent message is marked Failed."""
    import asyncio

    from ..services import bounce_service
    from ..services.bounce_service import bounce_note as bounce_note_text
    try:
        entries = await asyncio.to_thread(bounce_service.scan, body.days)
    except bounce_service.BounceScanError as exc:
        raise HTTPException(400, str(exc))
    permanent: dict[str, dict] = {}
    temporary: dict[str, dict] = {}
    for e in entries:
        (permanent if e["permanent"] else temporary)[e["email"]] = e
    for em in permanent:
        temporary.pop(em, None)
    db = user.db()
    doctors: list[dict] = []
    emails = list(permanent)
    for i in range(0, len(emails), 80):
        doctors += await db.select_all("doctors", [("email_norm", _in(emails[i:i + 80])), (
            "select", "id,doctor_name,department,email,email_norm,extra,sheet_error,source_spreadsheet_id,source_sheet_name,source_row_number")])
    logs: list[dict] = []
    ids = [e["original_message_id"] for e in permanent.values() if e.get("original_message_id")]
    for i in range(0, len(ids), 80):
        logs += await db.select_all("message_logs", [("provider_message_id", _in(ids[i:i + 80])), ("select", "id,recipient,status,provider_message_id")])
    for i in range(0, len(emails), 80):
        logs += await db.select_all("message_logs", [("recipient", _in(emails[i:i + 80])), ("channel", "eq.EMAIL"),
                                                     ("status", "in.(QUEUED,SENT)"), ("select", "id,recipient,status,provider_message_id")])
    logs = list({l["id"]: l for l in logs}.values())
    marked_docs = marked_logs = 0
    if body.apply:
        now = datetime.now(timezone.utc).isoformat()
        by_mid = {e["original_message_id"]: e for e in permanent.values() if e.get("original_message_id")}
        for l in logs:
            if l["status"] not in ("QUEUED", "SENT"):
                continue
            e = by_mid.get(l.get("provider_message_id")) or permanent.get((l.get("recipient") or "").lower())
            if not e:
                continue
            rows = await db.update("message_logs", [("id", f"eq.{l['id']}")], {
                "status": "FAILED", "failed_at": e.get("bounced_at") or now,
                "error": ("Bounced: " + (e.get("reason") or e.get("status") or "address not deliverable"))[:500]}, returning="id")
            marked_logs += len(rows)
        from ..services.bounce_service import bounce_note
        from ..services.message_render import email_blocked
        for d in doctors:
            old = (d.get("extra") or {}).get("Error") or ""
            if email_blocked(old) and old.strip().lower() != "invalid":
                continue   # already noted as bounced / invalid
            note = bounce_note(permanent[d["email_norm"]])
            rows = await db.update("doctors", [("id", f"eq.{d['id']}")], {"extra": {**(d.get("extra") or {}), "Error": note}},
                                   returning="id")
            marked_docs += len(rows)
        await audit("Email bounces applied", user, "doctors", None,
                    {"bounced": len(permanent), "doctors_marked": marked_docs, "messages_marked": marked_logs}, request)
    docs_by_email: dict[str, list[dict]] = {}
    for d in doctors:
        docs_by_email.setdefault(d["email_norm"], []).append({k: d.get(k) for k in (
            "id", "doctor_name", "department", "email", "sheet_error", "source_spreadsheet_id", "source_sheet_name", "source_row_number")})
    for e in permanent.values():
        e["note"] = bounce_note_text(e)
    return {
        "scanned_days": body.days, "notices": len(entries), "applied": body.apply,
        "doctors_marked": marked_docs, "messages_marked": marked_logs,
        "bounced": [{**{k: e[k] for k in ("email", "status", "reason", "bounced_at", "note")}, "doctors": docs_by_email.get(e["email"], [])}
                    for e in permanent.values()],
        "delayed": [{k: e[k] for k in ("email", "status", "reason", "bounced_at")} for e in temporary.values()],
    }


@router.post("/api/whatsapp/test")
async def whatsapp_test(user: CurrentUser = Depends(require_admin)):
    """Admin only, read-only: checks the chatbot WhatsApp connection by listing approved templates. Sends nothing."""
    try:
        return await whatsapp_service.ikris_templates()
    except whatsapp_service.ProviderNotConfigured as exc:
        raise HTTPException(400, str(exc))


class AIGenerateIn(BaseModel):
    doctor_id: str
    drug_id: str
    channel: Literal["WHATSAPP", "EMAIL"]
    objective: str | None = Field(None, max_length=500)
    template_id: str | None = None


@router.post("/api/ai/generate-message")
async def ai_generate(body: AIGenerateIn, request: Request, user: CurrentUser = Depends(get_current_user)):
    """Creates a single-doctor AI draft (a SINGLE campaign) and returns it for preview. Nothing is sent."""
    res = await cs.create_campaign(user.db(), user, {
        "name": "AI draft", "mode": "SINGLE", "objective": body.objective, "channel": body.channel,
        "message_method": "AI", "drug_mode": "MANUAL", "drug_id": body.drug_id, "template_id": None,
        "doctor_ids": [body.doctor_id]})
    gen = await cs.generate(user.db(), user, res["campaign"]["id"], limit=1)
    rows, _ = await user.db().select("generated_messages", {"campaign_id": f"eq.{res['campaign']['id']}", "select": "*"})
    return {"campaign_id": res["campaign"]["id"], "generated": gen, "messages": rows}


# ------------------------------------------------------------------ logs & analytics
async def _regulator_filter(db, regulator: str | None) -> tuple[str, str] | None:
    """message_logs.regulator is copied from the campaign by a trigger (logs without a campaign are FDA)."""
    return ("regulator", f"eq.{regulator}") if regulator else None


@router.get("/api/messages")
async def message_logs(
    status: str | None = None, channel: str | None = None, doctor_id: str | None = None,
    regulator: Literal["FDA", "EMA", "PMDA"] | None = None,
    page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=100),
    user: CurrentUser = Depends(get_current_user),
):
    p = [("select", "id,campaign_id,doctor_id,drug_id,channel,recipient,subject,message_text,status,error,provider,"
                    "provider_message_id,sent_at,delivered_at,read_at,failed_at,created_at,template_version,"
                    "doctor:doctors(doctor_name,institute),drug:fda_drugs(drug_name)"),
         ("order", "created_at.desc")]
    if status:
        p.append(("status", f"eq.{status}"))
    if channel in ("WHATSAPP", "EMAIL"):
        p.append(("channel", f"eq.{channel}"))
    if doctor_id:
        p.append(("doctor_id", f"eq.{doctor_id}"))
    rf = await _regulator_filter(user.db(), regulator)
    if rf:
        p.append(rf)
    rows, total = await user.db().select("message_logs", p, count=True, offset=(page - 1) * page_size, limit=page_size)
    return {"items": rows, "total": total or 0, "page": page, "page_size": page_size}


@router.get("/api/analytics")
async def analytics(days: int = Query(30, ge=1, le=365), regulator: Literal["FDA", "EMA", "PMDA"] | None = None,
                    user: CurrentUser = Depends(get_current_user)):
    since = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
    p = [("created_at", f"gte.{since}"), ("select", "channel,status")]
    rf = await _regulator_filter(user.db(), regulator)
    if rf:
        p.append(rf)
    logs = await user.db().select_all("message_logs", p)
    out: dict[str, dict[str, int]] = {"WHATSAPP": {}, "EMAIL": {}}
    for lg in logs:
        out[lg["channel"]][lg["status"]] = out[lg["channel"]].get(lg["status"], 0) + 1
    return {"days": days, "total": len(logs), "by_channel": out}


# ------------------------------------------------------------------ webhooks
def verify_chatbot_signature(secret: str, timestamp: str, raw: bytes, signature: str, now: float | None = None) -> bool:
    """Ikris chatbot callbacks: X-Ikris-Signature = "v1=" + hex(HMAC-SHA256(secret, f"{timestamp}.{body}"))."""
    import hashlib
    import hmac as _hmac
    if not (secret and timestamp.isdigit() and signature.startswith("v1=")):
        return False
    if abs((now if now is not None else time.time()) - int(timestamp)) > 600:
        return False
    expected = _hmac.new(secret.encode(), timestamp.encode() + b"." + raw, hashlib.sha256).hexdigest()
    return _hmac.compare_digest(expected, signature[3:])


def chatbot_events(payload: dict) -> tuple[list[dict], list[dict]]:
    """Maps chatbot events to the same shapes as the Cunnekt webhook (status events, inbound replies)."""
    kind = payload.get("type")
    d = payload.get("data") or {}
    if kind == "message.status" and d.get("wa_message_id"):
        return ([{"provider_message_id": str(d["wa_message_id"]), "status": str(d.get("status") or "").upper(),
                  "occurred_at": d.get("at"), "error": d.get("error"), "payload": d}], [])
    if kind == "message.received" and d.get("phone"):
        return ([], [{"id": str(d.get("wa_message_id") or d.get("message_id") or ""), "from": "".join(ch for ch in str(d["phone"]) if ch.isdigit()),
                      "type": str(d.get("attachment_type") or "text"), "text": str(d.get("text") or "")[:2000],
                      "occurred_at": d.get("received_at")}])
    return ([], [])


@router.post("/api/webhooks/ikris-chatbot")
async def ikris_chatbot_webhook(request: Request, token: str = Query(..., min_length=16, max_length=200)):
    """Signed callbacks from the Ikris chatbot (API Integration Center > Callback URL):
    doctor replies (message.received) and delivery status (message.status) for messages sent through its number."""
    raw = await request.body()
    secret = get_settings().chatbot_webhook_secret
    if not secret:
        raise HTTPException(503, "CHATBOT_WEBHOOK_SECRET is not configured.")
    if not verify_chatbot_signature(secret, request.headers.get("x-ikris-timestamp", ""), raw, request.headers.get("x-ikris-signature", "")):
        raise HTTPException(401, "Invalid signature")
    try:
        import json as _json
        payload = _json.loads(raw)
    except ValueError:
        raise HTTPException(400, "Invalid JSON")
    if payload.get("type") == "test.ping":
        return {"ok": True, "test": True}
    events, inbound = chatbot_events(payload)
    inbound = [m for m in inbound if m["id"] and m["from"]]
    db = PostgREST()
    n = replies = outreach = 0
    try:
        if events:
            n = await db.rpc("fda_record_status", {"p_token": token, "p_events": events})
            outreach = await db.rpc("outreach_record_status", {"p_token": token, "p_events": events})
        if inbound:
            replies = await db.rpc("record_whatsapp_inbound", {"p_token": token, "p_messages": inbound})
    except SupabaseError as exc:
        if "Invalid webhook token" in exc.message:
            raise HTTPException(401, "Invalid token")
        raise
    return {"ok": True, "updated": n, "outreach_updated": outreach, "replies_recorded": replies}


@router.post("/api/webhooks/cunnekt")
async def cunnekt_webhook(request: Request, token: str = Query(..., min_length=16, max_length=200)):
    """Delivery receipts from Cunnekt. Configure in Cunnekt > API Settings with the URL shown in the FDA settings."""
    try:
        payload = await request.json()
    except ValueError:
        raise HTTPException(400, "Invalid JSON")
    events = whatsapp_service.parse_webhook(payload)
    inbound = whatsapp_service.parse_inbound(payload)
    if not events and not inbound:
        return {"ok": True, "events": 0}
    db = PostgREST()
    n = replies = outreach = 0
    try:
        if events:
            n = await db.rpc("fda_record_status", {"p_token": token, "p_events": events})
            outreach = await db.rpc("outreach_record_status", {"p_token": token, "p_events": events})
        if inbound:
            # doctor replies, matched to doctors by WhatsApp number
            replies = await db.rpc("record_whatsapp_inbound", {"p_token": token, "p_messages": inbound})
    except SupabaseError as exc:
        if "Invalid webhook token" in exc.message:
            raise HTTPException(401, "Invalid token")
        raise
    return {"ok": True, "events": len(events), "updated": n, "outreach_updated": outreach,
            "inbound": len(inbound), "replies_recorded": replies}

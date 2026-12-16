"""Cunnekt WhatsApp Business API (https://docs.cunnekt.com).

- POST {base}sendtemplate   approved WhatsApp template (any time)
- POST {base}replymessage   free-form text (only inside the 24-hour service window)
Auth header: API-KEY. Results are whatever Cunnekt returns; nothing is simulated.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

import httpx

from ..core.config import get_settings


class ProviderNotConfigured(Exception):
    pass


@dataclass
class ProviderResult:
    ok: bool
    provider_message_id: str | None = None
    error: str | None = None
    response: dict[str, Any] = field(default_factory=dict)


def whatsapp_number(phone: str | None) -> str | None:
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) == 10 and digits[0] in "6789":
        return "91" + digits
    if len(digits) == 11 and digits.startswith("0"):
        return "91" + digits[1:]
    if 11 <= len(digits) <= 15:
        return digits
    return None


def _parse(resp: httpx.Response) -> ProviderResult:
    try:
        body = resp.json()
    except ValueError:
        body = {"raw": resp.text[:1000]}
    if not isinstance(body, dict):
        body = {"raw": body}
    # Cunnekt wraps the WhatsApp Cloud API reply: {"status": true, "data": {"messages": [{"id": ...}]}}
    inner = body.get("data") if isinstance(body.get("data"), dict) else body
    msg_id = None
    msgs = inner.get("messages")
    if isinstance(msgs, list) and msgs and isinstance(msgs[0], dict):
        msg_id = msgs[0].get("id")
    msg_id = msg_id or inner.get("message_id") or inner.get("id") or body.get("message_id")
    error = None
    err = body.get("error") or body.get("errors") or inner.get("error") or inner.get("errors")
    if isinstance(err, dict):
        error = err.get("message") or err.get("error_user_msg") or err.get("title") or str(err)
    elif isinstance(err, list) and err:
        error = str(err[0].get("message") or err[0].get("title") or err[0]) if isinstance(err[0], dict) else str(err[0])
    elif isinstance(err, str):
        error = err
    status_flag = str(body.get("status", "")).lower()
    if status_flag == "true":
        status_flag = ""
    if resp.status_code >= 400 or error or status_flag in ("error", "failed", "false") or not msg_id:
        error = error or body.get("message") or body.get("msg") or (
            f"HTTP {resp.status_code}" + ("" if msg_id else " (no message id returned)"))
        return ProviderResult(False, msg_id, str(error)[:500], body)
    return ProviderResult(True, str(msg_id), None, body)


async def _post(path: str, payload: dict[str, Any]) -> ProviderResult:
    s = get_settings()
    if not s.cunnekt_api_key:
        raise ProviderNotConfigured("CUNNEKT_API_KEY is not configured on the server.")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(25.0, connect=10.0)) as client:
            resp = await client.post(
                s.cunnekt_base_url + path, json=payload,
                headers={"API-KEY": s.cunnekt_api_key, "Content-Type": "application/json"},
            )
    except httpx.HTTPError as exc:
        return ProviderResult(False, None, f"Could not reach Cunnekt: {exc}", {})
    return _parse(resp)


async def _ikris(url: str, payload: dict[str, Any]) -> ProviderResult:
    """Ikris chatbot n8n webhooks (WhatsApp Cloud API behind them; the Meta token stays in n8n)."""
    s = get_settings()
    if not url:
        raise ProviderNotConfigured("The Ikris chatbot WhatsApp webhook is not configured (IKRIS_WA_API_URL / IKRIS_WA_SEND_URL).")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
            resp = await client.post(url, json=payload, headers={"x-ikris-secret": s.ikris_wa_secret, "Content-Type": "application/json"})
    except httpx.HTTPError as exc:
        return ProviderResult(False, None, f"Could not reach the chatbot WhatsApp webhook: {exc}", {})
    return parse_ikris(resp.status_code, resp.text)


def chatbot_copy_payload(to: str, text: str, wa_message_id: str | None, doctor_name: str | None) -> dict[str, Any]:
    """Outgoing copy for the chatbot's chat-ingest: no department / assignee, so chat routing is never changed."""
    return {"phone": "".join(ch for ch in to if ch.isdigit()), "direction": "out", "sender_type": "agent",
            "sender_name": "Doctor Dashboard", "text": (text or "")[:8000], "wa_message_id": wa_message_id,
            "customer_name": (doctor_name or None)}


async def log_to_chatbot(to: str, text: str, wa_message_id: str | None, doctor_name: str | None = None) -> bool:
    """Best effort: shows a message the dashboard sent through the chatbot number in the chatbot's Chat screen.
    It only records the message (the chatbot sends nothing and its AI is not triggered). Never raises."""
    s = get_settings()
    if not (s.use_ikris_chatbot and s.chatbot_ingest_url and s.chatbot_ingest_secret and wa_message_id):
        return False
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(10.0, connect=5.0)) as client:
            r = await client.post(s.chatbot_ingest_url, json=chatbot_copy_payload(to, text, wa_message_id, doctor_name),
                                  headers={"x-ikris-secret": s.chatbot_ingest_secret, "Content-Type": "application/json"})
        return r.status_code < 300
    except Exception:  # noqa: BLE001 — the WhatsApp send already succeeded; a missing chat copy must not fail it
        return False


async def ikris_templates(full: bool = False) -> dict[str, Any]:
    """Read-only connection check: lists the approved Meta templates through the chatbot's n8n webhook."""
    s = get_settings()
    if not s.use_ikris_chatbot:
        raise ProviderNotConfigured("WhatsApp is not set to the Ikris chatbot on this server.")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
            resp = await client.post(s.ikris_wa_api_url, json={"action": "list_templates"},
                                     headers={"x-ikris-secret": s.ikris_wa_secret, "Content-Type": "application/json"})
    except httpx.HTTPError as exc:
        return {"ok": False, "error": f"Could not reach the chatbot WhatsApp webhook: {exc}"}
    try:
        body = resp.json()
    except ValueError:
        return {"ok": False, "error": f"HTTP {resp.status_code}: {resp.text[:200]}"}
    data = (body or {}).get("data") or {}
    rows = data.get("data") if isinstance(data, dict) else None
    if resp.status_code >= 400 or not isinstance(rows, list):
        err = (data.get("error") or {}).get("message") if isinstance(data, dict) and isinstance(data.get("error"), dict) else None
        return {"ok": False, "error": err or body.get("error") or f"HTTP {resp.status_code}"}
    approved = []
    for t in rows:
        if t.get("status") != "APPROVED":
            continue
        item: dict[str, Any] = {"name": t.get("name"), "language": t.get("language"), "category": t.get("category")}
        if full:
            comps = t.get("components") or []
            header = next((c for c in comps if c.get("type") == "HEADER"), None) or {}
            body = next((c for c in comps if c.get("type") == "BODY"), None) or {}
            buttons = (next((c for c in comps if c.get("type") == "BUTTONS"), None) or {}).get("buttons") or []
            nums = [int(n) for n in re.findall(r"\{\{\s*(\d+)\s*\}\}", body.get("text") or "")]
            dynamic = any((b.get("type") == "URL" and "{{" in (b.get("url") or "")) or b.get("type") in ("COPY_CODE", "OTP", "FLOW")
                          for b in buttons)
            header_vars = "{{" in (header.get("text") or "")
            item.update({"id": t.get("id"), "header_format": header.get("format"), "header_text": header.get("text"),
                         "body_text": body.get("text"), "body_vars": max(nums) if nums else 0,
                         "sendable": not dynamic and not header_vars,
                         "note": "Has a dynamic button or header variable, which the dashboard cannot fill." if (dynamic or header_vars) else None})
        approved.append(item)
    return {"ok": True, "approved": approved}


def parse_ikris(status: int, text: str) -> ProviderResult:
    """n8n answers {ok, wa_message_id} (text) or {ok, data: <Meta JSON>} (templates)."""
    import json as _json
    try:
        body = _json.loads(text)
    except ValueError:
        body = {"raw": text[:1000]}
    if not isinstance(body, dict):
        body = {"raw": body}
    data = body.get("data") if isinstance(body.get("data"), dict) else body
    msg_id = body.get("wa_message_id")
    msgs = data.get("messages")
    if not msg_id and isinstance(msgs, list) and msgs and isinstance(msgs[0], dict):
        msg_id = msgs[0].get("id")
    err = data.get("error") or body.get("error")
    if isinstance(err, dict):
        err = err.get("error_user_msg") or (err.get("error_data") or {}).get("details") or err.get("message") or str(err)
    if status >= 400 or err or body.get("ok") is False or not msg_id:
        return ProviderResult(False, msg_id, str(err or f"HTTP {status}" + ("" if msg_id else " (no message id returned)"))[:500], body)
    return ProviderResult(True, str(msg_id), None, body)


async def send_text(to: str, body: str) -> ProviderResult:
    s = get_settings()
    if s.use_ikris_chatbot:
        return await _ikris(s.ikris_wa_send_url, {"to": to, "text": body[:4096], "media_url": "", "media_type": "", "file_name": ""})
    return await _post("replymessage", {
        "messaging_product": "whatsapp", "recipient_type": "individual", "to": to,
        "type": "text", "text": {"preview_url": False, "body": body[:4096]},
    })


async def send_template(to: str, template_name: str, language: str, params: list[str],
                        header_format: str | None = None, header_media_url: str | None = None) -> ProviderResult:
    template: dict[str, Any] = {"name": template_name, "language": {"code": language or "en"}}
    components: list[dict[str, Any]] = []
    if header_format in ("IMAGE", "VIDEO", "DOCUMENT") and header_media_url:
        key = header_format.lower()
        components.append({"type": "header", "parameters": [{"type": key, key: {"link": header_media_url}}]})
    if params:
        # WhatsApp rejects template parameters containing new lines, tabs or 4+ spaces in a row.
        clean = [re.sub(r"\s+", " ", str(p)).strip()[:1000] for p in params]
        components.append({"type": "body", "parameters": [{"type": "text", "text": p} for p in clean]})
    if components:
        template["components"] = components
    s = get_settings()
    if s.use_ikris_chatbot:
        return await _ikris(s.ikris_wa_api_url, {"action": "send_template", "to": to, "name": template_name,
                                                 "language": language or "en", "components": template.get("components", [])})
    return await _post("sendtemplate", {
        "messaging_product": "whatsapp", "recipient_type": "individual", "to": to,
        "type": "template", "template": template,
    })


def parse_webhook(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Delivery receipts (Meta Cloud API format, as Cunnekt forwards them)."""
    events = []
    entries = payload.get("entry") if isinstance(payload, dict) else None
    values = []
    if isinstance(entries, list):
        for e in entries:
            for ch in (e or {}).get("changes") or []:
                values.append((ch or {}).get("value") or {})
    elif isinstance(payload, dict) and "statuses" in payload:
        values.append(payload)
    for v in values:
        for st in v.get("statuses") or []:
            if not isinstance(st, dict) or not st.get("id"):
                continue
            err = None
            if st.get("errors"):
                e0 = st["errors"][0] if isinstance(st["errors"], list) else st["errors"]
                err = (e0.get("message") or e0.get("title") or str(e0)) if isinstance(e0, dict) else str(e0)
            ts = st.get("timestamp")
            occurred = None
            if ts and str(ts).isdigit():
                from datetime import datetime, timezone
                occurred = datetime.fromtimestamp(int(ts), tz=timezone.utc).isoformat()
            events.append({
                "provider_message_id": st["id"], "status": str(st.get("status", "")).upper(),
                "occurred_at": occurred, "error": err, "payload": st,
            })
    return events


def parse_inbound(payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Incoming WhatsApp messages (doctor replies), Meta Cloud API format as Cunnekt forwards them."""
    out: list[dict[str, Any]] = []
    values: list[dict[str, Any]] = []
    entries = payload.get("entry") if isinstance(payload, dict) else None
    if isinstance(entries, list):
        for e in entries:
            for ch in (e or {}).get("changes") or []:
                values.append((ch or {}).get("value") or {})
    elif isinstance(payload, dict) and "messages" in payload:
        values.append(payload)
    for v in values:
        for msg in v.get("messages") or []:
            if not isinstance(msg, dict) or not msg.get("id") or not msg.get("from"):
                continue
            mtype = str(msg.get("type") or "text")
            text = None
            if mtype == "text":
                text = (msg.get("text") or {}).get("body")
            elif mtype == "button":
                text = (msg.get("button") or {}).get("text")
            elif mtype == "interactive":
                it = msg.get("interactive") or {}
                text = ((it.get("button_reply") or {}).get("title") or (it.get("list_reply") or {}).get("title"))
            elif mtype in ("image", "video", "document", "audio"):
                text = (msg.get(mtype) or {}).get("caption")
            occurred = None
            ts = msg.get("timestamp")
            if ts and str(ts).isdigit():
                from datetime import datetime, timezone
                occurred = datetime.fromtimestamp(int(ts), tz=timezone.utc).isoformat()
            out.append({"id": str(msg["id"]), "from": str(msg["from"]), "type": mtype,
                        "text": (text or "")[:2000], "occurred_at": occurred})
    return out

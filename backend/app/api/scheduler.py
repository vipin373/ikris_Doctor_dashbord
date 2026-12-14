"""Reminder Scheduler and Drug Workspace helpers.

Nothing in this module sends a message. Scheduled reminders are dated to-dos; sending always
goes through the campaign preview -> approve -> send flow.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Literal
from urllib.parse import parse_qs, unquote, urlparse

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from ..core.security import CurrentUser, get_current_user
from ..services.audit import audit
from ..services.mapping import IST

router = APIRouter(prefix="/api/scheduler", tags=["scheduler"])

UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

# Zone is derived from the doctor's state (no stored zone column). Unknown states stay "Not set".
ZONES: dict[str, str] = {
    **{s: "North" for s in ("delhi", "new delhi", "haryana", "punjab", "chandigarh", "uttar pradesh", "uttarakhand",
                            "himachal pradesh", "jammu & kashmir", "jammu and kashmir", "ladakh", "rajasthan")},
    **{s: "South" for s in ("karnataka", "kerala", "tamil nadu", "tamilnadu", "telangana", "andhra pradesh",
                            "puducherry", "pondicherry")},
    **{s: "East" for s in ("west bengal", "odisha", "orissa", "bihar", "jharkhand", "assam", "meghalaya", "manipur",
                           "mizoram", "nagaland", "tripura", "arunachal pradesh", "sikkim")},
    **{s: "West" for s in ("maharashtra", "gujarat", "goa", "madhya pradesh", "chhattisgarh")},
}


# NPP rows have a city but no state; these cities map to a zone directly.
CITY_ZONES: dict[str, str] = {
    **{c: "North" for c in ("delhi", "new delhi", "south delhi", "west delhi", "east delhi", "north delhi", "center delhi",
                            "central delhi", "uttar pardesh", "uttar pradesh", "chandigarh", "mohali", "gurugram", "gurgaon",
                            "jaipur", "faridabad", "lucknow", "panchkula", "ludhiana", "vasundhara", "gaziabad", "ghaziabad",
                            "noida", "greater noida", "jodhpur", "amritsar", "dehradun", "kanpur", "varanasi", "agra")},
    **{c: "South" for c in ("hyderabad", "secunderabad", "bangalore", "bengaluru", "karnataka", "vijayawada", "visakhapatnam",
                            "vizag", "mysore", "mysuru", "chennai", "vellore", "kochi", "cochin", "trivandrum",
                            "thiruvananthapuram", "coimbatore", "madurai", "kozhikode", "calicut", "manipal", "mangalore")},
    **{c: "East" for c in ("kolkata", "calcutta", "bhubaneswar", "patna", "guwahati", "ranchi", "cuttack")},
    **{c: "West" for c in ("mumbai", "navi mumbai", "thane", "pune", "ahmedabad", "surat", "vadodara", "nagpur", "indore",
                           "bhopal", "raipur", "nashik", "goa", "panaji")},
}


def zone_for(state: str | None, city: str | None = None) -> str | None:
    if state and state.strip().lower() in ZONES:
        return ZONES[state.strip().lower()]
    if city:
        return CITY_ZONES.get(city.strip().lower())
    return None


def _today():
    return datetime.now(IST).date()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ids(ids: list[str]) -> list[str]:
    bad = [i for i in ids if not UUID_RE.match(i)]
    if bad:
        raise HTTPException(400, "Invalid doctor id.")
    return ids


DOCTOR_COLS = ("id,doctor_name,specialty,sub_department,department,category,institute,city,state,bdm,"
               "email,whatsapp_number,contact_number")


def _doctor_out(d: dict) -> dict:
    return {
        "id": d["id"], "name": d["doctor_name"], "specialty": d.get("specialty") or d.get("sub_department"),
        "department": d.get("department"), "category": d.get("category"), "institute": d.get("institute"),
        "city": d.get("city"), "state": d.get("state"), "zone": zone_for(d.get("state"), d.get("city")), "salesperson": d.get("bdm"),
        "has_email": bool(d.get("email")), "has_whatsapp": bool(d.get("whatsapp_number") or d.get("contact_number")),
    }


@router.get("/doctors")
async def doctors(user: CurrentUser = Depends(get_current_user)):
    rows = await user.db().select_all("doctors", [("select", DOCTOR_COLS), ("order", "doctor_name.asc")])
    return {"items": [_doctor_out(d) for d in rows]}


# ------------------------------------------------------------------ reminders
REM_SELECT = ("id,doctor_id,due_date,interval_days,step,step_label,channels,include_read_listen,re_remind_days,status,campaign_id,"
              "group_id,note,created_at,done_at,doctor:doctors(" + DOCTOR_COLS + ")")


def _rem_out(r: dict) -> dict:
    d = r.pop("doctor", None)
    r["doctor"] = _doctor_out(d) if d else None
    return r


@router.get("/reminders")
async def list_reminders(user: CurrentUser = Depends(get_current_user)):
    rows = await user.db().select_all("scheduled_reminders", [("select", REM_SELECT), ("status", "neq.CANCELLED"),
                                                              ("order", "due_date.asc,created_at.asc")])
    today = _today().isoformat()
    items = [_rem_out(r) for r in rows]
    pending = [r for r in items if r["status"] == "PENDING"]
    return {
        "today": today, "items": items,
        "counts": {"scheduled": len(items), "pending": len(pending),
                   "overdue": sum(1 for r in pending if r["due_date"] < today),
                   "due_today": sum(1 for r in pending if r["due_date"] == today),
                   "in_campaign": sum(1 for r in items if r["status"] == "IN_CAMPAIGN"),
                   "sent": sum(1 for r in items if r["status"] == "SENT")},
    }


class StepIn(BaseModel):
    interval_days: int = Field(ge=1, le=730)  # days after the previous step (step 1: after today)


class ScheduleIn(BaseModel):
    doctor_ids: list[str] = Field(min_length=1, max_length=5000)
    interval_days: int = Field(ge=1, le=730)
    steps: list[StepIn] | None = Field(None, max_length=3)
    channels: list[Literal["WHATSAPP", "EMAIL"]] = Field(min_length=1, max_length=2)
    include_read_listen: bool = True
    re_remind_days: int | None = Field(None, ge=1, le=365)
    group_id: str | None = None
    note: str | None = Field(None, max_length=500)


@router.post("/reminders")
async def schedule(body: ScheduleIn, request: Request, user: CurrentUser = Depends(get_current_user)):
    ids = list(dict.fromkeys(_ids(body.doctor_ids)))
    if body.group_id and not UUID_RE.match(body.group_id):
        raise HTTPException(400, "Invalid group id.")
    steps = [st.interval_days for st in (body.steps or [])] or [body.interval_days]
    db = user.db()
    created = skipped = 0
    dues: list[str] = []
    day = _today()
    for n, gap in enumerate(steps, start=1):
        day = day + timedelta(days=gap)
        due = day.isoformat()
        dues.append(due)
        existing: set[str] = set()
        for i in range(0, len(ids), 200):
            chunk = ids[i:i + 200]
            rows, _ = await db.select("scheduled_reminders", [("select", "doctor_id"), ("due_date", f"eq.{due}"),
                                                              ("status", "in.(PENDING,IN_CAMPAIGN)"),
                                                              ("doctor_id", f"in.({','.join(chunk)})")])
            existing |= {r["doctor_id"] for r in rows}
        new = [{
            "doctor_id": d, "due_date": due, "interval_days": gap, "channels": sorted(set(body.channels)),
            "include_read_listen": body.include_read_listen, "re_remind_days": body.re_remind_days,
            "group_id": body.group_id, "note": body.note, "created_by": user.id,
            "step": n, "step_label": f"Email {n}" if len(steps) > 1 else None,
        } for d in ids if d not in existing]
        for i in range(0, len(new), 500):
            await db.insert("scheduled_reminders", new[i:i + 500])
        created += len(new)
        skipped += len(existing)
    await audit("Reminders scheduled", user, "scheduled_reminders", None,
                {"created": created, "skipped": skipped, "due_dates": dues, "channels": body.channels}, request)
    return {"created": created, "skipped_existing": skipped, "due_date": dues[0], "due_dates": dues}


class StatusIn(BaseModel):
    status: Literal["PENDING", "SENT", "CANCELLED"]


@router.put("/reminders/{reminder_id}")
async def set_status(reminder_id: str, body: StatusIn, request: Request, user: CurrentUser = Depends(get_current_user)):
    if not UUID_RE.match(reminder_id):
        raise HTTPException(400, "Invalid id.")
    rows = await user.db().update("scheduled_reminders", [("id", f"eq.{reminder_id}")], {
        "status": body.status, "updated_at": _now(),
        "done_at": _now() if body.status in ("SENT", "CANCELLED") else None,
        **({"campaign_id": None} if body.status == "PENDING" else {}),
    }, returning="id")
    if not rows:
        raise HTTPException(404, "Reminder not found")
    await audit("Reminder updated", user, "scheduled_reminders", reminder_id, {"status": body.status}, request)
    return {"ok": True}


class LinkIn(BaseModel):
    reminder_ids: list[str] = Field(min_length=1, max_length=5000)
    campaign_id: str


@router.post("/reminders/link-campaign")
async def link_campaign(body: LinkIn, request: Request, user: CurrentUser = Depends(get_current_user)):
    ids = _ids(body.reminder_ids + [body.campaign_id])[:-1]
    db = user.db()
    for i in range(0, len(ids), 200):
        await db.update("scheduled_reminders", [("id", f"in.({','.join(ids[i:i + 200])})"), ("status", "eq.PENDING")],
                        {"status": "IN_CAMPAIGN", "campaign_id": body.campaign_id, "updated_at": _now()})
    await audit("Reminders linked to campaign", user, "scheduled_reminders", body.campaign_id, {"count": len(ids)}, request)
    return {"ok": True}


# ------------------------------------------------------------------ sent history
@router.get("/sent-history")
async def sent_history(user: CurrentUser = Depends(get_current_user)):
    """Which doctors already received each email / WhatsApp, from the real communication log."""
    rows = await user.db().select_all("communication_events", [
        ("select", "doctor_id,department,channel,direction,event_type,status,occurred_at"), ("order", "id.asc")])
    # A real reply (not an auto-reply) on the same channel, as on the dashboard.
    replied = {(r["doctor_id"], r["channel"]) for r in rows if r["direction"] == "INBOUND" and r["status"] == "Replied"}
    out: dict[tuple[str, str, str], dict] = {}
    for r in rows:
        if r["direction"] != "OUTBOUND" or r["event_type"] in ("Email reply",):
            continue
        key = (r["event_type"], r["channel"], r["department"])
        g = out.setdefault(key, {"label": r["event_type"], "channel": r["channel"], "department": r["department"],
                                 "sent": set(), "failed": set(), "not_sent": set(), "last_sent": None, "messages": 0})
        st = (r["status"] or "").lower()
        bucket = "sent" if st in ("sent", "delivered", "opened", "clicked", "read", "replied", "auto-reply") else "failed" if st == "failed" else "not_sent"
        g[bucket].add(r["doctor_id"])
        if bucket == "sent":
            g["messages"] += 1
        if bucket == "sent" and r.get("occurred_at") and (g["last_sent"] is None or r["occurred_at"] > g["last_sent"]):
            g["last_sent"] = r["occurred_at"]
    items = []
    for g in out.values():
        sent = g["sent"]
        if not sent:
            continue
        items.append({
            "label": g["label"], "channel": g["channel"], "department": g["department"], "last_sent": g["last_sent"],
            "sent_doctor_ids": sorted(sent), "no_reply_doctor_ids": sorted(d for d in sent if (d, g["channel"]) not in replied),
            "replied": sum(1 for d in sent if (d, g["channel"]) in replied), "failed": len(g["failed"] - sent), "sent_messages": g["messages"],
        })
    items.sort(key=lambda x: -len(x["sent_doctor_ids"]))
    totals = {ch: {"messages": sum(i["sent_messages"] for i in items if i["channel"] == ch),
                   "doctors": len({d for i in items if i["channel"] == ch for d in i["sent_doctor_ids"]})}
              for ch in ("EMAIL", "WHATSAPP")}
    return {"items": items, "totals": totals}


# ------------------------------------------------------------------ groups
class GroupIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    color: Literal["blue", "green", "amber", "red", "purple", "gold"] = "blue"
    description: str | None = Field(None, max_length=300)
    filters: dict = Field(default_factory=dict)
    doctor_ids: list[str] = Field(default_factory=list, max_length=5000)


@router.get("/groups")
async def list_groups(user: CurrentUser = Depends(get_current_user)):
    rows, _ = await user.db().select("reminder_groups", {"select": "*", "order": "created_at.desc"})
    return rows


@router.post("/groups")
async def create_group(body: GroupIn, request: Request, user: CurrentUser = Depends(get_current_user)):
    data = body.model_dump()
    data["doctor_ids"] = list(dict.fromkeys(_ids(data["doctor_ids"])))
    data["name"] = data["name"].strip()
    rows = await user.db().insert("reminder_groups", {**data, "created_by": user.id}, returning="*")
    await audit("Doctor group created", user, "reminder_groups", rows[0]["id"], {"name": data["name"], "doctors": len(data["doctor_ids"])}, request)
    return rows[0]


@router.put("/groups/{group_id}")
async def update_group(group_id: str, body: GroupIn, request: Request, user: CurrentUser = Depends(get_current_user)):
    if not UUID_RE.match(group_id):
        raise HTTPException(400, "Invalid id.")
    data = body.model_dump()
    data["doctor_ids"] = list(dict.fromkeys(_ids(data["doctor_ids"])))
    rows = await user.db().update("reminder_groups", [("id", f"eq.{group_id}")], {**data, "updated_at": _now()}, returning="*")
    if not rows:
        raise HTTPException(404, "Group not found")
    await audit("Doctor group updated", user, "reminder_groups", group_id, {"doctors": len(data["doctor_ids"])}, request)
    return rows[0]


@router.delete("/groups/{group_id}")
async def delete_group(group_id: str, request: Request, user: CurrentUser = Depends(get_current_user)):
    if not UUID_RE.match(group_id):
        raise HTTPException(400, "Invalid id.")
    await user.db().delete("reminder_groups", [("id", f"eq.{group_id}")])
    await audit("Doctor group deleted", user, "reminder_groups", group_id, {}, request)
    return {"ok": True}


# ------------------------------------------------------------------ drug from URL
WORKSPACE_DRUG_COLS = (
    "id,application_number,drug_name,brand_name,generic_name,active_ingredient,manufacturer,dosage_form,strength,route,"
    "indication,pharm_class,therapeutic_area,therapeutic_areas,department,classification_status,fda_status,approval_date,"
    "latest_action_date,marketing_status,fda_source_url,drugs_at_fda_url,label_url,india_status,regulator,orphan"
)


class UrlIn(BaseModel):
    url: str = Field(min_length=8, max_length=2000)


def url_terms(url: str) -> tuple[list[str], list[str]]:
    """Application numbers and name words found in an FDA / EMA / PMDA / DailyMed URL (no page is fetched)."""
    p = urlparse(url.strip())
    if p.scheme not in ("http", "https") or not p.netloc:
        raise HTTPException(400, "Enter a full http(s) link.")
    text = unquote(p.path + " " + p.query)
    numbers = set(re.findall(r"EMEA/H/C/\d{6}", text, flags=re.I))
    for key, vals in parse_qs(p.query).items():
        if key.lower() in ("applno", "appl_no", "application_number", "event"):
            numbers |= {v for v in vals if re.fullmatch(r"\d{5,7}", v)}
    numbers |= set(re.findall(r"(?:NDA|BLA|ANDA)[ _-]?(\d{5,7})", text, flags=re.I))
    segs = [s for s in re.split(r"[/?&=]", p.path) if s]
    stop = {"en", "medicines", "human", "epar", "drugs", "drug", "news", "press", "announcements", "fda", "www",
            "html", "htm", "php", "aspx", "index", "approves", "approval", "approved", "new", "the", "for", "with",
            "and", "of", "in", "to", "a", "treatment", "patients", "scripts", "cder", "daf", "label", "dailymed",
            "search", "cfm", "spl", "lookup", "setid", "summary", "opinion", "product", "information", "overview",
            "pdf", "files", "documents", "assessment", "report", "public", "media", "download"}
    words: list[str] = []
    for s in segs[-3:]:
        for w in re.split(r"[-_.\s]+", s.lower()):
            if len(w) >= 4 and w.isalpha() and w not in stop and w not in words:
                words.append(w)
    return sorted(numbers), words[:6]


@router.post("/drug-from-url")
async def drug_from_url(body: UrlIn, user: CurrentUser = Depends(get_current_user)):
    numbers, words = url_terms(body.url)
    db = user.db()
    found: dict[str, dict] = {}
    for n in numbers:
        rows, _ = await db.select("fda_drugs", [("select", WORKSPACE_DRUG_COLS), ("application_number", f"ilike.*{n}*"), ("limit", "5")])
        found.update({r["id"]: r for r in rows})
    if not found:
        clean = body.url.strip().split("#")[0]
        for col in ("drugs_at_fda_url", "label_url", "fda_source_url"):
            rows, _ = await db.select("fda_drugs", [("select", WORKSPACE_DRUG_COLS), (col, f"eq.{clean}"), ("limit", "5")])
            found.update({r["id"]: r for r in rows})
    if not found:
        for w in words:
            rows, _ = await db.select("fda_drugs", [("select", WORKSPACE_DRUG_COLS), ("search_text", f"ilike.*{w}*"),
                                                    ("order", "approval_date.desc.nullslast"), ("limit", "5")])
            found.update({r["id"]: r for r in rows})
            if found:
                break
    return {"items": list(found.values())[:10], "numbers": numbers, "words": words,
            "note": None if found else "No drug in your FDA / EMA / PMDA data matches this link. Try the drug name instead."}

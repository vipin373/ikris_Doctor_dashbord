import pytest
from fastapi import HTTPException

from app.api.scheduler import url_terms, zone_for


def test_zone_for():
    assert zone_for("Delhi") == "North"
    assert zone_for(" tamil nadu ") == "South"
    assert zone_for("Maharashtra") == "West"
    assert zone_for("West Bengal") == "East"
    assert zone_for("Outside India") is None
    assert zone_for(None) is None


def test_url_terms_fda_and_ema():
    n, _ = url_terms("https://www.accessdata.fda.gov/scripts/cder/daf/index.cfm?event=overview.process&ApplNo=215310")
    assert n == ["215310"]
    n, w = url_terms("https://www.ema.europa.eu/en/medicines/human/EPAR/lynavoy")
    assert n == [] and w == ["lynavoy"]
    _, w = url_terms("https://www.fda.gov/news-events/press-announcements/fda-approves-ziftomenib-acute-myeloid-leukemia")
    assert "ziftomenib" in w


def test_url_terms_rejects_non_http():
    with pytest.raises(HTTPException):
        url_terms("javascript:alert(1)")


def test_zone_from_city_for_npp_rows():
    assert zone_for(None, "South Delhi") == "North"
    assert zone_for(None, "Bengaluru") == "South"
    assert zone_for(None, "Mumbai") == "West"
    assert zone_for("Kerala", "Mumbai") == "South"
    assert zone_for(None, "Atlantis") is None


def test_dashboard_coverage_counts():
    from app.api.core import template_coverage as coverage
    docs = [
        {"id": "a", "department": "NPP", "email_norm": "a@x.com", "whatsapp_number": "91", "extra": {}},
        {"id": "b", "department": "NPP", "email_norm": None, "whatsapp_number": None, "extra": {}},
        {"id": "c", "department": "RARE_DISEASES", "email_norm": "c@x.com", "whatsapp_number": "91",
         "extra": {"Error": "Invalid", "Email Template 1": "Sent"}},
        {"id": "d", "department": "RARE_DISEASES", "email_norm": "d@x.com", "whatsapp_number": None,
         "extra": {"Error": "Email Valid"}},
    ]
    ev = [{"doctor_id": "a", "channel": "EMAIL", "direction": "OUTBOUND", "event_type": "1st Mail", "status": "Sent"},
          {"doctor_id": "a", "channel": "EMAIL", "direction": "OUTBOUND", "event_type": "20th Mail", "status": "Failed"}]
    out = coverage(docs, ev, ["NPP", "RARE_DISEASES"])
    t = {x["label"]: x for x in out["templates"]}
    assert t["1st Email"]["sent"] == 1 and t["1st Email"]["remaining_valid"] == 0
    assert t["20th Email"]["sent"] == 0 and t["20th Email"]["remaining_valid"] == 1
    assert t["Email Template 1"]["sent"] == 1 and t["Email Template 1"]["remaining_valid"] == 1
    assert "1st Email" not in {x["label"] for x in coverage(docs, ev, ["RARE_DISEASES"])["templates"]}


def test_auto_template_flag_is_not_stored():
    from app.api.campaigns import CampaignIn
    c = CampaignIn(name="x", mode="BULK", channel="EMAIL", message_method="MANUAL", drug_mode="MANUAL",
                   drug_id="d", doctor_ids=["a"], auto_template=True)
    assert "auto_template" not in c.model_dump(exclude={"auto_template"})


def test_chatbot_signature_and_events():
    import hashlib, hmac
    from app.api.campaigns import chatbot_events, verify_chatbot_signature
    body = b'{"type":"message.received"}'
    sig = "v1=" + hmac.new(b"whsec_x", b"1000." + body, hashlib.sha256).hexdigest()
    assert verify_chatbot_signature("whsec_x", "1000", body, sig, now=1100)
    assert not verify_chatbot_signature("whsec_x", "1000", body, sig, now=5000)        # too old
    assert not verify_chatbot_signature("whsec_y", "1000", body, sig, now=1100)        # wrong secret
    ev, inb = chatbot_events({"type": "message.received", "data": {"phone": "+91 98765 43210", "text": "Interested", "wa_message_id": "wamid.1", "received_at": "2026-12-14T10:00:00Z"}})
    assert ev == [] and inb[0]["from"] == "919876543210" and inb[0]["text"] == "Interested"
    ev, inb = chatbot_events({"type": "message.status", "data": {"wa_message_id": "wamid.2", "status": "read"}})
    assert ev[0]["status"] == "READ" and inb == []


def test_parse_ikris_send_results():
    from app.services.whatsapp_service import parse_ikris
    assert parse_ikris(200, '{"ok":true,"wa_message_id":"wamid.A"}').provider_message_id == "wamid.A"
    assert parse_ikris(200, '{"ok":true,"data":{"messages":[{"id":"wamid.B"}]}}').ok
    r = parse_ikris(200, '{"ok":true,"data":{"error":{"message":"Template not found"}}}')
    assert not r.ok and "Template" in r.error


def test_chatbot_body_mapping():
    from app.api.fda_templates import chatbot_body
    assert chatbot_body("Dear {{1}}, update on {{2}}.", ["doctor_name", "drug_name"]) == "Dear {{doctor_name}}, update on {{drug_name}}."
    assert chatbot_body("No vars", []) == "No vars"


def test_chatbot_copy_payload_never_routes():
    from app.services.whatsapp_service import chatbot_copy_payload
    p = chatbot_copy_payload("+91 84486-45084", "Hello", "wamid.X", "Dr. Vipin")
    assert p["phone"] == "918448645084" and p["direction"] == "out" and p["sender_type"] == "agent"
    assert "department" not in p and "assigned_to" not in p and "inquiry_id" not in p


def test_rpc_void_returns_none(monkeypatch):
    import asyncio
    import httpx
    from app.core import supabase as sb

    class FakeClient:
        async def post(self, *a, **k):
            return httpx.Response(204, request=httpx.Request("POST", "https://x/rpc/f"))
    monkeypatch.setattr(sb, "http", lambda: FakeClient())
    db = sb.PostgREST.__new__(sb.PostgREST)
    db.base, db.headers = "https://x", {}
    assert asyncio.run(db.rpc("fda_record_send", {"p_log_id": 1})) is None


def test_kol_fields_from_record_only():
    from app.services.message_render import kol_fields
    d = {"regulator": "FDA", "approval_date": "2022-09-30", "brand_name": "Lytgobi", "generic_name": "FUTIBATINIB",
         "dosage_form": "TABLET", "route": "ORAL", "strength": "4MG", "manufacturer": "TAIHO ONCOLOGY",
         "pharm_class": ["Kinase Inhibitors [MoA]"], "indication": "LYTGOBI is a kinase inhibitor indicated for X.",
         "drugs_at_fda_url": "https://www.accessdata.fda.gov/x"}
    f = kol_fields(d)
    assert f["approval_text"] == "USFDA approved on 30 September 2022" and f["mechanism"] == "Kinase Inhibitors"
    assert f["dosage"] == "Tablet · route: oral · strength: 4MG" and f["read_link"].startswith("https://")
    e = kol_fields({"regulator": "EMA", "generic_name": "x"})
    assert e["approval_text"] == "EMA authorised" and "prescribing information" in e["dosage"]


def test_clean_label_text():
    from app.services.message_render import clean_label_text
    t = "X is indicated for Y [see Dosage and Administration ( 2.1 )] . Approved ( 1 , 2.1 ) here."
    assert clean_label_text(t) == "X is indicated for Y. Approved here."

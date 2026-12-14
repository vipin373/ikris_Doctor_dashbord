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

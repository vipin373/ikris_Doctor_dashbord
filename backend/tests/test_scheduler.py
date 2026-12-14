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

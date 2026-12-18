"""Add doctor: validation, de-duplication key, department access."""
import asyncio

import pytest
from fastapi import HTTPException

from app.api import doctors
from app.api.doctors import DoctorCreate, doctor_payload
from app.core.security import CurrentUser


def _user(role):
    return CurrentUser(id="u1", email="u@example.com", name="U", role=role, token="t")


def test_payload_normalises_and_keys_on_email_then_phone_then_name():
    p = doctor_payload(DoctorCreate(department="NPP", doctor_name="  Dr. Asha  Rao ", email="Asha.Rao@Hosp.org ",
                                    whatsapp_number="+91 98765 43210", category="a"), "me@x.com")
    assert p["doctor_name"] == "Dr. Asha Rao" and p["email"] == "asha.rao@hosp.org"
    assert p["dedupe_key"] == "e:asha.rao@hosp.org" and p["phone_norm"] == "9876543210" and p["category"] == "A"
    p = doctor_payload(DoctorCreate(department="NPP", doctor_name="Asha Rao", contact_number="09876543210"), "me@x.com")
    assert p["dedupe_key"] == "p:9876543210"
    p = doctor_payload(DoctorCreate(department="RARE_DISEASES", doctor_name="Dr Asha Rao", institute="AIIMS  Delhi"), "me@x.com")
    assert p["dedupe_key"] == "n:asha rao|aiims delhi" and p["data_issues"] == ["no_contact"]


@pytest.mark.parametrize("kw,msg", [
    ({"doctor_name": "  "}, "name"),
    ({"email": "not-an-email"}, "valid email"),
    ({"whatsapp_number": "12345"}, "phone"),
    ({"category": "D"}, "Category"),
])
def test_payload_rejects_bad_input(kw, msg):
    base = {"department": "NPP", "doctor_name": "Asha Rao"}
    with pytest.raises(HTTPException) as e:
        doctor_payload(DoctorCreate(**{**base, **kw}), "me@x.com")
    assert e.value.status_code == 422 and msg in e.value.detail


def test_npp_user_cannot_add_to_rare_disease():
    with pytest.raises(HTTPException) as e:
        asyncio.run(doctors.create_doctor(DoctorCreate(department="RARE_DISEASES", doctor_name="X Y"), None, _user("NPP")))
    assert e.value.status_code == 403


def test_create_returns_existing_doctor_instead_of_duplicate(monkeypatch):
    class DB:
        async def rpc(self, fn, args):
            assert fn == "doctor_create" and args["p"]["department"] == "RARE_DISEASES"
            return [{"doctor_id": "d-1", "created": False, "existing_name": "Dr Asha Rao"}]

    monkeypatch.setattr(CurrentUser, "db", lambda self: DB())
    res = asyncio.run(doctors.create_doctor(DoctorCreate(department="RARE_DISEASES", doctor_name="Asha Rao", email="a@b.com"),
                                            None, _user("RARE_DISEASES")))
    assert res == {"id": "d-1", "created": False, "existing_name": "Dr Asha Rao"}

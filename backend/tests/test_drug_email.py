"""Drug Intelligence email (regulatory-update format), optional sections, 'Dr.' added once."""
import pytest

from app.services import drug_email as de
from app.services.message_render import doctor_display_name, render

VANFLYTA = {
    "regulator": "FDA", "drug_name": "Vanflyta", "brand_name": "Vanflyta", "generic_name": "Quizartinib",
    "active_ingredient": "Quizartinib Dihydrochloride", "manufacturer": "Daiichi Sankyo Inc.", "approval_date": "2023-07-20",
    "dosage_form": "Tablet", "route": "Oral", "marketing_status": "Prescription", "retrieved_at": "2026-12-18T00:00:00+00:00",
    "department": "ONCOLOGY", "therapeutic_areas": ["ONCOLOGY", "HEMATOLOGY"], "pharm_class": [],
    "label_url": "https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=x",
    "drugs_at_fda_url": "https://www.accessdata.fda.gov/scripts/cder/daf/index.cfm?event=overview.process&ApplNo=216993",
    "indication": "VANFLYTA is indicated in combination with standard cytarabine and anthracycline induction and cytarabine "
                  "consolidation, for the treatment of adult patients with newly diagnosed acute myeloid leukemia (AML) that is "
                  "FLT3-ITD-positive as detected by an FDA-approved test [see Dosage and Administration (2.1)] . VANFLYTA is a "
                  "kinase inhibitor indicated in combination with standard cytarabine and anthracycline induction, for the treatment "
                  "of adult patients with newly diagnosed AML that is FLT3-ITD-positive. ( 1 ) Limitations of Use: VANFLYTA is not "
                  "indicated as maintenance monotherapy following allogeneic HSCT. ( 1 ) Limitations of Use VANFLYTA is not indicated "
                  "as maintenance monotherapy following allogeneic HSCT [see Clinical Studies (14) ] .",
}


@pytest.mark.parametrize("raw,shown", [
    ("Asha Rao", "Dr. Asha Rao"), ("Dr Asha Rao", "Dr. Asha Rao"), ("DR.ASHA RAO", "Dr. Asha Rao"),
    ("Dr. Dr. Asha Rao", "Dr. Asha Rao"), ("Doctor Asha Rao", "Dr. Asha Rao"), ("dr asha rao", "Dr. Asha Rao"),
    ("Prof. Dr. K. Rao", "Prof. Dr. K. Rao"), ("  ", None),
])
def test_dr_is_added_exactly_once(raw, shown):
    assert doctor_display_name(raw) == shown


def test_optional_section_kept_only_with_a_value():
    t = "for your patients{{#hospital_name}} at {{hospital_name}}{{/hospital_name}}."
    assert render(t, {"hospital_name": "TESDELHI"})[0] == "for your patients at TESDELHI."
    out, missing, unknown = render(t, {"hospital_name": None})
    assert out == "for your patients." and missing == [] and unknown == []


def test_vanflyta_email_matches_the_requested_format():
    r = de.build([VANFLYTA])
    h = r["html"]
    assert r["subject"] == "Regulatory update: VANFLYTA® (Quizartinib) Tablets – FDA approved July 20, 2023"
    assert "Dear {{doctor_name}}," in h and "Dear Dr." not in h          # 'Dr.' comes from the name, once
    assert "<p>We at IKRIS PHARMA are glad to present the summarized updates of recently approved novel therapies.</p>" in h
    for part in ("VANFLYTA® (Quizartinib) Tablets", "Daiichi Sankyo Inc.", "Quizartinib Dihydrochloride", "July 20, 2023",
                 "Oral Tablet", "Prescription", "retrieved 18 Dec 2026", "intended for healthcare professionals"):
        assert part in h
    ind, limits = de.split_indication(VANFLYTA["indication"])
    assert ind.count("indicated") == 1 and "[see" not in ind and "( 1 )" not in ind      # highlights + references removed
    assert limits == "VANFLYTA is not indicated as maintenance monotherapy following allogeneic HSCT."
    assert "This FDA-approved kinase inhibitor represents an important therapeutic option for your patients with " \
           "newly diagnosed acute myeloid leukemia (AML) that is FLT3-ITD-positive." in h and "hospital" not in h
    assert 'href="https://dailymed.nlm.nih.gov/' in h and "Drugs@FDA</a>" in h
    out, missing, unknown = render(h, {"doctor_name": doctor_display_name("DR. ADWAITA GORE"), "hospital_name": "TESDELHI"}, escape_html=True)
    assert "Dear Dr. Adwaita Gore," in out and "TESDELHI" not in out and not missing and not unknown


def test_fields_the_record_lacks_are_left_out():
    d = {**VANFLYTA, "manufacturer": None, "dosage_form": None, "route": None, "marketing_status": None,
         "indication": "VANFLYTA is indicated for AML."}
    h = de.build([d])["html"]
    assert "Manufacturer" not in h and "Dosage Form" not in h and "Limitations of Use" not in h and "Marketing Status" not in h
    assert "This FDA-approved therapy represents an important therapeutic option for your patients." in h


def test_layout_does_not_repeat_header_or_source():
    from app.services.message_render import email_document
    drug = {"regulator": "FDA", "drug_name": "Vanflyta", "drugs_at_fda_url": "https://www.accessdata.fda.gov/x",
            "label_url": "https://dailymed.nlm.nih.gov/x", "last_synced_at": "2026-12-18T00:00:00Z",
            "indication": "VANFLYTA is a kinase inhibitor indicated for the treatment of adult patients with AML.",
            "approval_date": "2023-07-20"}
    body = de.build([drug])["html"]
    doc = email_document(body, drug, {"name": "Ikris Pharma Network"})
    assert doc.count("Source:") == 1
    assert "font-size:18px" not in doc and doc.count("Dear ") == 1   # header bar only, no second title in the body


def test_drug_update_email_variable_is_known():
    from app.services.message_render import VARIABLE_NAMES
    assert "drug_update_email" in VARIABLE_NAMES


def test_template_token_expands_to_the_drug_update(monkeypatch):
    import asyncio
    from app.services import campaign_service as cs
    from app.services.message_render import render, context_for
    drug = {"id": "d1", "regulator": "FDA", "drug_name": "Vanflyta", "generic_name": "quizartinib", "molecule_key": None,
            "indication": "VANFLYTA is a kinase inhibitor indicated for the treatment of adult patients with AML.",
            "approval_date": "2023-07-20", "manufacturer": "Daiichi Sankyo Inc."}
    html_body = asyncio.run(cs.drug_update_html(None, drug, {"name": "Ikris Pharma Network"}))
    out, missing, unknown = render("{{drug_update_email}}".replace("{{drug_update_email}}", html_body),
                                   context_for({"doctor_name": "DR. ASHA RAO"}, drug, {}), escape_html=True)
    assert "Dear Dr. Asha Rao," in out and "Dr. Dr." not in out and not missing and not unknown
    assert "July 20, 2023" in out and "Daiichi Sankyo Inc." in out


def test_numbered_indications_become_bullets_without_repeats():
    t = ("WILSERDLY is an estrogen receptor antagonist indicated: as a single agent for the adjuvant treatment of adults "
         "with ER+, HER2- early breast cancer. in combination with everolimus for the treatment of adults with ESR1-mutated "
         "metastatic breast cancer. 1.1 Early Breast Cancer WILSERDLY, as a single agent, is indicated for the adjuvant "
         "treatment of adults with ER+, HER2- early breast cancer. 1.2 Locally Advanced or Metastatic Breast Cancer WILSERDLY, "
         "in combination with everolimus, is indicated for the treatment of adults with ESR1-mutated metastatic breast cancer.")
    main, _ = de.split_indication(t, "Wilserdly")
    lines = main.split("\n")
    assert lines[0].startswith("Early Breast Cancer: WILSERDLY, as a single agent")
    assert lines[1].startswith("Locally Advanced or Metastatic Breast Cancer: WILSERDLY, in combination")
    h = de.build([{"regulator": "FDA", "drug_name": "Wilserdly", "indication": t, "approval_date": "2026-11-16"}])["html"]
    assert h.count("<li") == 2 and "indicated: as a single agent" not in h

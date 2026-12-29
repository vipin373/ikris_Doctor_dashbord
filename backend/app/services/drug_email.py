"""Drug Intelligence email in the "regulatory update" format:

    Ikris Pharma Network
    Dear Dr. <name>,
    We at IKRIS PHARMA are glad to present the summarized updates of recently approved novel therapies.
    Drug Name / Manufacturer / Active Ingredient / <Regulator> Approval Date / Indication / Limitations of Use /
    Dosage Form / Marketing Status
    This FDA-approved <class> represents an important therapeutic option for your patients with <condition>.
    Best regards, Ikris Pharma Network
    Source: … (links), retrieved <date>. This information is intended for healthcare professionals.

Built once per drug; the doctor's name stays as {{doctor_name}}, filled per doctor when the messages are
generated. No hospital name (as asked).
Only facts on the record are used; a field the record does not state is left out.
"""

from __future__ import annotations

import html
import re
from datetime import date
from difflib import SequenceMatcher
from typing import Any

REG = {
    "FDA": {"word": "FDA", "date_label": "FDA Approval Date",
            "source": "U.S. Food and Drug Administration", "links": (("drugs_at_fda_url", "Drugs@FDA"), ("label_url", "FDA label"))},
    "EMA": {"word": "EMA", "date_label": "EMA Approval Date (EU marketing authorisation)",
            "source": "European Medicines Agency", "links": (("drugs_at_fda_url", "EPAR"), ("label_url", "Product information"))},
    "PMDA": {"word": "PMDA", "date_label": "PMDA Approval Date (Japan)",
             "source": "Pharmaceuticals and Medical Devices Agency, Japan", "links": (("label_url", "PMDA record"),)},
}

_HEMATOLOGIC = re.compile(r"leuk|lymphom|myelom|myelodysplas|myelofibros|mastocytosis|macroglobulin|waldenstr", re.I)


def long_date(value: Any) -> str | None:
    """'2023-07-20' -> 'July 20, 2023'."""
    try:
        d = value if isinstance(value, date) else date.fromisoformat(str(value)[:10])
    except (TypeError, ValueError):
        return None
    return f"{d.strftime('%B')} {d.day}, {d.year}"


def _clean(t: str) -> str:
    t = re.sub(r"\s*\[see [^\]]*\]", "", t, flags=re.I)
    t = re.sub(r"\s*\((?:[^()]*?,\s*)?see section[^()]*\)", "", t, flags=re.I)   # (for …, see section 4.2)
    t = re.sub(r"\.(?=[A-Z])", ". ", t)                                             # '4.2).In' -> '. In'
    t = re.sub(r"\(\s*[\d.,\s]+\)", "", t)          # ( 1 ), ( 1, 2.1 )
    t = re.sub(r"\s+([.,;:])", r"\1", t)
    t = re.sub(r"\s{2,}", " ", t)
    return t.strip(" .;") + "." if t.strip(" .;") else ""


def _sentences(t: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.;])\s+(?=[A-Z])", t) if s.strip()]


def _norm(s: str) -> str:
    s = re.sub(r"\bis an? [a-z0-9\-\s/()]+? indicated", "is indicated", s.lower())
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _dedupe(text: str) -> str:
    kept: list[str] = []
    for s in _sentences(text):
        if any(SequenceMatcher(None, _norm(s), _norm(k)).ratio() > 0.85 for k in kept):
            continue
        kept.append(s)
    return " ".join(kept)


_HIGHLIGHT = re.compile(r"(?<=[.;]\s)[A-Z][A-Za-z0-9\-]* is an? [a-z][a-z0-9\-\s/]{2,60}? indicated\b")


def _drop_highlights(text: str) -> str:
    """FDA label text = section 1 followed by the Highlights ('X is a kinase inhibitor indicated …'): keep section 1."""
    m = _HIGHLIGHT.search(text)
    if m and re.search(r"\bindicated\b", text[:m.start()], re.I):
        return text[:m.start()]
    return text


_SECTION_NO = re.compile(r"(?:(?<=\s)|^)1\.\d{1,2}\s+(?=[A-Z])")


def _numbered_sections(text: str, brand: str | None = None) -> list[str] | None:
    """Label text with sub-sections ('1.1 Early Breast Cancer WILSERDLY, as a single agent, is indicated …'):
    one 'Heading: text' item per sub-section. Any summary before 1.1 repeats them and is dropped."""
    marks = list(_SECTION_NO.finditer(text))
    if len(marks) < 2:
        return None
    names = [n for n in {(brand or "").strip(), (brand or "").split(" ")[0].strip()} if len(n) >= 3]
    items = []
    for i, m in enumerate(marks):
        chunk = text[m.end(): marks[i + 1].start() if i + 1 < len(marks) else len(text)].strip()
        # heading = the words before the medicine's name ("WILSERDLY, as a single agent, is indicated …")
        pos = min([x.start() for n in names for x in [re.search(rf"\b{re.escape(n)}\b", chunk[:160], re.I)] if x] or [-1])
        head = chunk[:pos].strip(" :-–") if pos > 0 else ""
        if 2 <= len(head) <= 120 and not re.search(r"[.;]", head):
            items.append(f"{head}: {_clean(chunk[pos:])}")
        else:
            items.append(_clean(chunk))
    return [x for x in items if x]


def split_indication(text: str | None, brand: str | None = None) -> tuple[str | None, str | None]:
    """(indication, limitations of use) from label text that may repeat itself (section 1 + highlights)."""
    if not text or not text.strip():
        return None, None
    parts = re.split(r"\bLimitations? of Use\s*:?\s*", text, flags=re.I)
    sections = _numbered_sections(parts[0], brand)
    if sections:
        main = "\n".join(_dedupe(x) for x in sections) or None
    else:
        main = _dedupe(_clean(_drop_highlights(parts[0]))) or None
    limits = None
    if len(parts) > 1:
        limits = _dedupe(_clean(" ".join(parts[1:]))) or None
    return main, limits


def drug_class(drug: dict) -> str | None:
    """'kinase inhibitor' from 'VANFLYTA is a kinase inhibitor indicated…', else the pharmacologic class."""
    m = re.search(r"\bis an? ([a-z][a-z0-9\-\s/]{2,60}?) indicated", drug.get("indication") or "")
    if m and len(m.group(1).split()) <= 6:
        return m.group(1).strip()
    for c in drug.get("pharm_class") or []:
        if c and c.strip().endswith("[EPC]"):
            return re.sub(r"\s*\[EPC\]$", "", c).strip().lower()
    return None


def condition(indication: str | None) -> str | None:
    """'newly diagnosed acute myeloid leukemia (AML) that is FLT3…-positive' from '…treatment of adult patients with …'."""
    if not indication:
        return None
    # several indications (e.g. RCC, HCC and thyroid cancer): naming only the first would mislead, so none
    if len(re.findall(r"\b(?:treatment|therapy|prevention) (?:of|in)\b", indication, re.I)) > 1:
        return None
    m = re.search(r"\b(?:treatment|therapy) of (?:adult |pediatric |adult and pediatric )?(?:patients?|adults|children)"
                  r"(?: (?:aged )?\d+ (?:years|months)(?: of age)?(?: and older)?)? with (.+?)(?=,? as detected|,? as determined|,? who |,? whose |,? after |,? following |;|\.\s|\.$|$)",
                  indication, flags=re.I)
    if not m:
        return None
    c = m.group(1).strip(" ,")
    return c if 3 <= len(c) <= 180 else None


def area_phrase(drugs: list[dict]) -> str:
    areas = {a for d in drugs for a in (d.get("therapeutic_areas") or [])} | {d.get("department") for d in drugs}
    text = " ".join(d.get("indication") or "" for d in drugs)
    if "ONCOLOGY" in areas and ("HEMATOLOGY" in areas or _HEMATOLOGIC.search(text)):
        return "hematologic oncology"
    if "ONCOLOGY" in areas:
        return "oncology"
    if "HEMATOLOGY" in areas:
        return "hematology"
    if "RARE_DISEASE" in areas:
        return "rare diseases"
    return "specialty therapeutics"


def _title(s: str) -> str:
    return " ".join(w if any(c.isupper() for c in w[1:]) else w[:1].upper() + w[1:].lower() for w in s.split())


def _plural_form(form: str | None) -> str | None:
    if not form:
        return None
    f = _title(form.split(",")[0].strip())
    return f + "s" if f.split()[-1] in ("Tablet", "Capsule") else f


def drug_title(d: dict) -> str:
    """'VANFLYTA® (Quizartinib) Tablets'."""
    reg = d.get("regulator") or "FDA"
    brand = (d.get("brand_name") or d.get("drug_name") or "").strip()
    generic = _title((d.get("generic_name") or d.get("active_ingredient") or "").strip())
    if reg == "PMDA":                       # Japanese product names already carry the form and strength
        return f"{brand} ({generic})" if generic and generic.lower() not in brand.lower() else brand
    branded = bool(brand) and generic.lower().split(" ")[0] not in brand.lower()   # 'Enzalutamide Accordpharma' is a generic
    head = f"{brand.upper()}®" if branded else (_title(brand) if brand else generic)
    form = _plural_form(d.get("dosage_form"))
    out = f"{head} ({generic})" if branded and generic else head
    return f"{out} {form}" if form and form.lower() not in out.lower() else out


def _e(s: Any) -> str:
    return html.escape(str(s), quote=True)


OWN_SOURCE = "<!--ikris:own-source-->"
INTRO = "We at IKRIS PHARMA are glad to present the summarized updates of recently approved novel therapies."   # wording given by Ikris


def _field(label: str, value: str | None, block: bool = False) -> str:
    if not value:
        return ""
    if block:
        lines = [x for x in value.split("\n") if x.strip()]
        if len(lines) > 1:   # one bullet per indication
            items = "".join(f'<li style="margin:0 0 6px">{_e(x)}</li>' for x in lines)
            return f'<p style="margin:14px 0 4px"><strong>{_e(label)}:</strong></p>\n<ul style="margin:0 0 8px;padding-left:20px">{items}</ul>\n'
        return f'<p style="margin:14px 0 4px"><strong>{_e(label)}:</strong></p>\n<p style="margin:0 0 8px">{_e(value)}</p>\n'
    return f'<p style="margin:0 0 8px"><strong>{_e(label)}:</strong> {_e(value)}</p>\n'


def build(drugs: list[dict], guideline: str | None = None, disclaimer: str | None = None,
          sender: str = "Ikris Pharma Network") -> dict[str, str]:
    """Subject and HTML body for one medicine (one record per regulator, the primary first)."""
    if not drugs:
        raise ValueError("No drug")
    p = drugs[0]
    reg = p.get("regulator") or "FDA"
    cfg = REG.get(reg, REG["FDA"])
    title = drug_title(p)
    indication, limits = split_indication(p.get("indication"), p.get("brand_name") or p.get("drug_name"))
    approvals = [(REG.get(d.get("regulator") or "FDA", REG["FDA"]), long_date(d.get("approval_date"))) for d in drugs]
    form = " ".join(x for x in (_title(p.get("route") or "") or None, _title((p.get("dosage_form") or "").split(",")[0]) or None) if x)
    klass = drug_class(p)
    cond = condition(indication)
    words = "/".join(dict.fromkeys(c["word"] for c, dt in approvals if dt)) or cfg["word"]

    out = [
        OWN_SOURCE,   # the email layout shows the sender in its header bar and skips its own source line
        "<p>Dear {{doctor_name}},</p>",
        f"<p>{_e(INTRO)}</p>",
        _field("Drug Name", title),
        _field("Manufacturer", p.get("manufacturer")),
        _field("Active Ingredient", _title(p.get("active_ingredient") or "") or None),
    ]
    for c, dt in approvals:
        out.append(_field(c["date_label"], dt))
    out += [
        _field("Indication", indication, block=True),
        _field("Limitations of Use", limits, block=True),
        _field("Dosage Form", form or None),
        _field("Marketing Status", p.get("marketing_status")),
    ]
    if guideline and guideline.strip():
        out.append(_field("Guideline note", guideline.strip(), block=True))
    kind = "diagnostic" if re.search(r"diagnostic|imaging|contrast agent", f"{klass or ''} {indication or ''}", re.I) else "therapeutic"
    closing = (f"This {words}-approved {klass or ('agent' if kind == 'diagnostic' else 'therapy')} represents an important "
               f"{kind} option for your patients" + (f" with {cond}" if cond else ""))
    out.append(f"<p>{_e(closing)}.</p>")
    out.append(f"<p>Best regards,<br>{_e(sender)}</p>")
    parts, seen = [], set()
    for d in drugs:   # one source per regulator in the email (FDA first, then EMA / PMDA)
        c = REG.get(d.get("regulator") or "FDA", REG["FDA"])
        if c["source"] in seen:
            continue
        seen.add(c["source"])
        links = " · ".join(f'<a href="{_e(d[k])}" style="color:#0b63c5">{_e(name)}</a>'
                           for k, name in c["links"] if (d.get(k) or "").startswith("https://"))
        retrieved = d.get("retrieved_at") or d.get("last_synced_at")
        when = date.fromisoformat(str(retrieved)[:10]).strftime("%d %b %Y") if retrieved else None
        tr = " (translated from Japanese)" if (d.get("application_number") or "").startswith("PMDA-JP-") else ""
        parts.append(_e(c["source"]) + (f" ({links})" if links else "") + (f", retrieved {when}" if when else "") + tr)
    source = "Source: " + "; ".join(parts) + ". This information is intended for healthcare professionals."
    if disclaimer and disclaimer.strip():
        source += " " + _e(disclaimer.strip())
    out.append(f'<p style="margin-top:18px;font-size:12px;color:#555">{source}</p>')
    first_date = next((dt for _, dt in approvals if dt), None)
    subject = f"Regulatory update: {title} – {cfg['word']} approved" + (f" {first_date}" if first_date else "")
    return {"subject": subject, "html": "\n".join(x for x in out if x)}

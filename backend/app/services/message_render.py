"""Template variables and rendering.

FDA variables are filled only from the stored FDA record. A variable with no
value is reported, never guessed, and a message with unresolved variables
cannot be approved.
"""

from __future__ import annotations

import html
import re
from datetime import date
from typing import Any

from .drug_classifier import AREA_LABEL
from .regulators import info as regulator_info

VARIABLES: list[tuple[str, str, str]] = [
    # (name, group, description)
    ("doctor_name", "Doctor", "Doctor's name, with Dr. prefix"),
    ("hospital_name", "Doctor", "Hospital / institute"),
    ("specialty", "Doctor", "Specialty"),
    ("department", "Doctor", "Department"),
    ("city", "Doctor", "City"),
    ("drug_name", "FDA", "Drug name (FDA)"),
    ("brand_name", "FDA", "Brand name (FDA)"),
    ("active_ingredient", "FDA", "Active ingredient (FDA)"),
    ("drug_with_ingredient", "FDA", "Drug name with active ingredient, e.g. Jaypirca (Pirtobrutinib)"),
    ("indication", "FDA", "Indication, short (first part of the FDA label indication)"),
    ("indication_full", "FDA", "Indication, full FDA label text (long; best for email)"),
    ("therapeutic_area", "FDA", "Therapeutic area"),
    ("fda_status", "FDA", "Regulatory status (FDA / EMA / PMDA, as stored for the drug)"),
    ("fda_approval_date", "FDA", "Approval date (FDA / EMA / PMDA, as stored for the drug)"),
    ("regulator", "FDA", "Regulator short name: FDA, EMA or PMDA"),
    ("regulator_name", "FDA", "Regulator full name, e.g. European Medicines Agency"),
    ("approval_region", "FDA", "Where it is approved: USA, European Union or Japan"),
    ("manufacturer", "FDA", "Manufacturer / applicant (FDA)"),
    ("approval_text", "FDA", "Approval line with the full date, e.g. USFDA approved on 23 September 2026"),
    ("approval_year", "FDA", "Year of approval"),
    ("dosage", "FDA", "Dosage form, route and strength from the record (or a pointer to the prescribing information)"),
    ("mechanism", "FDA", "Pharmacologic class / mechanism from the record (or a pointer to the prescribing information)"),
    ("read_link", "FDA", "Link to the full prescribing information (FDA: DailyMed label; EMA: EPAR product information; PMDA: PMDA page)"),
    ("listen_link", "FDA", "LISTEN link: page that reads the drug summary aloud"),
    ("drug_update_email", "FDA", "Email only: the whole Ikris drug update (Dear Dr. …, drug facts, approvals incl. EMA / PMDA, indication, source)"),
    ("sender_name", "Sender", "Sender name"),
    ("sender_phone", "Sender", "Sender phone"),
    ("sender_email", "Sender", "Sender email"),
]
VARIABLE_NAMES = {v[0] for v in VARIABLES}
FDA_VARIABLES = {v[0] for v in VARIABLES if v[1] == "FDA"}
SECTION_RE = re.compile(r"\{\{#(\w+)\}\}(.*?)\{\{/\1\}\}", re.S)
TAG_RE = re.compile(r"\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}")
DEPARTMENT_NAME = {"NPP": "NPP", "RARE_DISEASES": "Rare Diseases"}


def doctor_display_name(name: str | None) -> str | None:
    """'Asha Rao', 'Dr Asha Rao', 'DR.ASHA RAO', 'Doctor Asha Rao', 'Dr. Dr. Asha Rao' -> 'Dr. Asha Rao' (never 'Dr. Dr.').
    A name that starts with Prof. keeps its own title."""
    if not name or not name.strip():
        return None
    n = re.sub(r"\s+", " ", name).strip()
    if re.match(r"^prof(essor)?\b", n, re.I):
        return n
    rest = n
    while True:
        stripped = re.sub(r"^(dr|doctor)\b\.?\s*", "", rest, flags=re.I).strip()
        if stripped == rest:
            break
        rest = stripped
    if rest.isupper() or rest.islower():     # 'ADWAITA GORE' / 'adwaita gore' -> 'Adwaita Gore'
        rest = " ".join(w[:1].upper() + w[1:].lower() for w in rest.split())
    return f"Dr. {rest}" if rest else None


def _fmt_date(value: Any) -> str | None:
    if not value:
        return None
    try:
        d = value if isinstance(value, date) else date.fromisoformat(str(value)[:10])
    except ValueError:
        return None
    return d.strftime("%d %b %Y")


SECTION_REF = re.compile(r"\(\s*\d+(?:\.\d+)*\s*\)|\b(?:Studies with|Limitations of Use|Limitation of Use|The effects diminish)\b", re.I)


def indication_summary(text: str | None, limit: int = 320) -> str | None:
    """The opening of the FDA indication, verbatim, cut before section references,
    study details and limitations. Never rewritten, only shortened."""
    if not text or not text.strip():
        return None
    t = re.sub(r"\s+", " ", text).strip()
    m = SECTION_REF.search(t)
    if m and m.start() > 40:
        t = t[:m.start()].rstrip(" ;:,")
    if len(t) > limit:
        cut = t[:limit]
        end = max(cut.rfind(". "), cut.rfind("; "))
        t = (cut[:end + 1] if end > 80 else cut.rsplit(" ", 1)[0]).rstrip(" ;:,") + " …"
    elif not t.endswith((".", "…")):
        t += "."
    return t


def drug_with_ingredient(drug: dict) -> str | None:
    name = drug.get("drug_name") or drug.get("brand_name")
    ing = drug.get("active_ingredient") or drug.get("generic_name")
    if name and ing and ing.strip().lower() not in name.lower():
        return f"{name} ({ing.strip().title() if ing.isupper() else ing.strip()})"
    return name or ing


def context_for(doctor: dict | None, drug: dict | None, sender: dict | None) -> dict[str, str | None]:
    doctor = doctor or {}
    drug = drug or {}
    sender = sender or {}
    area = drug.get("therapeutic_area") or AREA_LABEL.get(drug.get("department") or "")
    return {
        "doctor_name": doctor_display_name(doctor.get("doctor_name")),
        "hospital_name": doctor.get("institute"),
        "specialty": doctor.get("specialty") or doctor.get("sub_department"),
        "department": doctor.get("sub_department") or DEPARTMENT_NAME.get(doctor.get("department") or ""),
        "city": doctor.get("city"),
        "drug_name": drug.get("drug_name"),
        "brand_name": drug.get("brand_name"),
        "active_ingredient": drug.get("active_ingredient") or drug.get("generic_name"),
        "drug_with_ingredient": drug_with_ingredient(drug),
        "indication": indication_summary(drug.get("indication")),
        "indication_full": clean_label_text(drug.get("indication")),
        "therapeutic_area": area,
        "fda_status": drug.get("fda_status"),
        "fda_approval_date": _fmt_date(drug.get("approval_date")),
        "regulator": regulator_info(drug.get("regulator"))["short"] if drug else None,
        "regulator_name": regulator_info(drug.get("regulator"))["authority"].split(" (")[0] if drug else None,
        "approval_region": regulator_info(drug.get("regulator"))["region"] if drug else None,
        "manufacturer": drug.get("manufacturer"),
        **kol_fields(drug),
        "sender_name": sender.get("name") or None,
        "sender_phone": sender.get("phone") or None,
        "sender_email": sender.get("email") or None,
    }


def clean_label_text(t: str | None) -> str | None:
    """Label text without cross-references such as "[see Dosage and Administration ( 2.1 )]" or "( 1 , 2.1 )"."""
    if not t:
        return t
    t = re.sub(r"\s*\[see [^\]]*\]", "", t, flags=re.I)
    t = re.sub(r"\(\s*\d+(\.\d+)?(\s*,\s*\d+(\.\d+)?)*\s*\)", "", t)
    t = re.sub(r"\s+([.,;:])", r"\1", t)
    return re.sub(r"\s{2,}", " ", t).strip()


_APPROVAL_WORD = {"FDA": "USFDA approved", "EMA": "EMA authorised", "PMDA": "PMDA (Japan) approved"}
_SPOKEN_WORD = {"FDA": "approved by USFDA", "EMA": "authorised by EMA", "PMDA": "approved by PMDA in Japan"}
_PI = "Refer to the full prescribing information."


def _long_date(value: str | None) -> str | None:
    """'2026-09-23' -> '23 September 2026'."""
    try:
        d = date.fromisoformat(str(value)[:10])
    except (TypeError, ValueError):
        return None
    return f"{d.day} {d.strftime('%B')} {d.year}"


def _title(s: str | None) -> str:
    return " ".join(w[:1].upper() + w[1:].lower() for w in (s or "").split())


def kol_fields(drug: dict) -> dict[str, str | None]:
    """Values for the KOL brief templates, only from the drug record; never invented."""
    if not drug:
        return {k: None for k in ("approval_text", "approval_year", "dosage", "mechanism", "read_link", "listen_link")}
    import base64
    from urllib.parse import urlencode
    from ..core.config import get_settings
    reg = (drug.get("regulator") or "FDA").upper()
    year = (drug.get("approval_date") or "")[:4] or None
    full_date = _long_date(drug.get("approval_date"))
    approval = _APPROVAL_WORD.get(reg, f"{reg} approved") + (f" on {full_date}" if full_date else f" in {year}" if year else "")
    parts = [_title(drug.get("dosage_form")), f"route: {drug['route'].lower()}" if drug.get("route") else None,
             f"strength: {drug['strength']}" if drug.get("strength") else None]
    dosage = " · ".join(p for p in parts if p) or None
    classes = [re.sub(r"\s*\[[A-Za-z]+\]\s*$", "", c).strip() for c in (drug.get("pharm_class") or []) if c]
    mechanism = "; ".join(dict.fromkeys(c for c in classes if c)) or None
    read = drug.get("label_url") or drug.get("drugs_at_fda_url") or drug.get("fda_source_url")
    generic = (drug.get("generic_name") or drug.get("active_ingredient") or drug.get("drug_name") or "").lower()
    brand = (drug.get("brand_name") or "").strip()
    brand = brand.upper() if brand and brand.lower() != generic else ""
    form = " ".join(x for x in [drug.get("strength"), (drug.get("dosage_form") or "").lower()] if x)
    spoken = [
        f"{brand + ' is ' + generic if brand else generic.capitalize()}{' ' + form if form else ''}"
        f"{' from ' + _title(drug.get('manufacturer')) if drug.get('manufacturer') else ''}"
        f" and was {_SPOKEN_WORD.get(reg, 'approved')}{' in ' + year if year else ''}.",
        indication_summary(drug.get("indication")) or "",
        f"It is available as {dosage.replace(' · ', ', ')}." if dosage else "",
        f"{brand or generic.capitalize()} belongs to the class: {mechanism}." if mechanism else "",
    ]
    script = "\n\n".join(p for p in spoken if p)
    title = f"{brand}® ({generic})" if brand else generic.capitalize()
    t = base64.urlsafe_b64encode(script.encode()).decode().rstrip("=")
    base = (get_settings().app_url or "").rstrip("/")
    return {
        "approval_text": approval, "approval_year": year,
        "dosage": dosage or _PI, "mechanism": mechanism or _PI,
        "read_link": read, "listen_link": f"{base}/listen?{urlencode({'n': title, 't': t})}" if base else None,
    }


def render(text: str | None, ctx: dict[str, str | None], escape_html: bool = False) -> tuple[str, list[str], list[str]]:
    """Returns (rendered, missing variables, unknown variables)."""
    missing: list[str] = []
    unknown: list[str] = []

    def sub(m: re.Match) -> str:
        name = m.group(1)
        if name not in VARIABLE_NAMES:
            unknown.append(name)
            return m.group(0)
        value = ctx.get(name)
        if value is None or str(value).strip() == "":
            missing.append(name)
            return m.group(0)
        value = str(value)
        return html.escape(value) if escape_html else value

    def section(m: re.Match) -> str:
        name = m.group(1)
        if name not in VARIABLE_NAMES:
            unknown.append(name)
            return ""
        value = ctx.get(name)
        return m.group(2) if value is not None and str(value).strip() else ""

    out = SECTION_RE.sub(section, text or "")      # {{#name}} … {{/name}}: kept only when name has a value
    out = TAG_RE.sub(sub, out)
    return out, sorted(set(missing)), sorted(set(unknown))


def unresolved(text: str | None) -> list[str]:
    return sorted({m.group(1) for m in TAG_RE.finditer(text or "")})


def looks_like_html(text: str | None) -> bool:
    return bool(re.search(r"<\s*(p|div|br|table|ul|ol|li|strong|h[1-6]|a)\b", text or "", re.I))


def plain_to_html(text: str) -> str:
    paras = [p.strip() for p in re.split(r"\n\s*\n", text.strip()) if p.strip()]
    return "".join(f"<p>{html.escape(p).replace(chr(10), '<br>')}</p>" for p in paras)


BLOCKED_EMAIL_RE = re.compile(r"invalid|bounce", re.I)


def email_blocked(error: str | None) -> bool:
    """The sheet's / dashboard's Error says the email does not work ("Invalid", "BOUNCED: …")."""
    return bool(BLOCKED_EMAIL_RE.search(str(error or "")))


def email_send_blocked(error: str | None) -> bool:
    """Ikris rule for sending: anything written in the Error column means the email is not sent."""
    return bool(str(error or "").strip())


def html_to_text(body: str) -> str:
    t = re.sub(r"<\s*br\s*/?>", "\n", body, flags=re.I)
    t = re.sub(r"</\s*(p|div|h[1-6]|li|tr)\s*>", "\n\n", t, flags=re.I)
    t = re.sub(r"<[^>]+>", "", t)
    t = html.unescape(t)
    return re.sub(r"\n{3,}", "\n\n", t).strip()


def email_document(body_html: str, drug: dict | None, sender: dict | None) -> str:
    """Wraps the approved body in the Ikris email layout with the FDA source footer."""
    sender = sender or {}
    source = ""
    if drug and "<!--ikris:own-source-->" not in body_html:   # the Drug Intelligence email lists its sources itself
        reg = regulator_info(drug.get("regulator"))
        links = []
        if drug.get("drugs_at_fda_url"):
            links.append(f'<a href="{html.escape(drug["drugs_at_fda_url"])}" style="color:#172A5C">{html.escape(reg["record_link"])}</a>')
        if drug.get("label_url") and drug.get("label_url") != drug.get("drugs_at_fda_url"):
            links.append(f'<a href="{html.escape(drug["label_url"])}" style="color:#172A5C">{html.escape(reg["label_link"])}</a>')
        retrieved = _fmt_date(drug.get("last_synced_at") or drug.get("retrieved_at"))
        source = (
            '<p style="margin:16px 0 0;font-size:11px;color:#6b7280">Source: ' + html.escape(reg["authority"].split(" (")[0])
            + (f" ({' · '.join(links)})" if links else "")
            + (f", retrieved {retrieved}" if retrieved else "")
            + ("; table extracted and edited by Ikris" if drug.get("regulator") == "PMDA" else "")
            + ". This information is intended for healthcare professionals.</p>"
        )
    contact = " · ".join(html.escape(x) for x in (sender.get("phone"), sender.get("email")) if x)
    return (
        '<!doctype html><html><body style="margin:0;background:#f4f6fa;font-family:Arial,Helvetica,sans-serif">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fa;padding:24px 0">'
        '<tr><td align="center"><table role="presentation" width="600" cellpadding="0" cellspacing="0" '
        'style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden">'
        '<tr><td style="background:#172A5C;color:#ffffff;padding:16px 24px;font-size:16px;font-weight:bold">'
        f'{html.escape(sender.get("name") or "Ikris Pharma Network")}</td></tr>'
        f'<tr><td style="padding:24px;font-size:14px;line-height:1.6;color:#1f2937">{body_html}{source}</td></tr>'
        '<tr><td style="padding:12px 24px;border-top:1px solid #e5e7eb;font-size:11px;color:#6b7280">'
        f'{html.escape(sender.get("name") or "Ikris Pharma Network")}{" · " + contact if contact else ""}</td></tr>'
        '</table></td></tr></table></body></html>'
    )


NUMBER_RE = re.compile(r"(?<![A-Za-z])\d[\d,]*(?:\.\d+)?%?")


def fact_guard(generated: str, allowed_sources: list[str | None]) -> list[str]:
    """Numbers / percentages / years in AI text must exist in the supplied data."""
    haystack = " ".join(s for s in allowed_sources if s)
    haystack_digits = {re.sub(r"[,]", "", m) for m in NUMBER_RE.findall(haystack)}
    issues = []
    for m in NUMBER_RE.findall(html_to_text(generated)):
        token = re.sub(r"[,]", "", m)
        if token.rstrip("%") in {"1", "2", "3"} and not token.endswith("%"):
            continue  # list numbering and the like
        if token not in haystack_digits and token.rstrip("%") not in haystack_digits:
            issues.append(m)
    return sorted(set(issues))

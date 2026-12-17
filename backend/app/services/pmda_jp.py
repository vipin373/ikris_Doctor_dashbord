"""Japan: PMDA's Japanese list of approved new drugs (承認品目一覧（新医薬品）), one Excel file per fiscal year.

Why this source: approvals are granted by the Minister of Health, Labour and Welfare (MHLW); the official
table of them is published by PMDA, in Japanese, within weeks. PMDA's English "List of Approved Products"
(the PDF upload) follows months later.

Terms (https://www.pmda.go.jp/0048.html): content may be reused under the Public Data License 1.0 with the
source cited and edits marked. PMDA asks that downloads be kept to the minimum necessary and does not allow
applications that crawl and download automatically. So this module only runs when an Admin presses the
button: it reads the list index, the year pages of the current and previous fiscal year, and their Excel
files (5 requests), with no schedule and no crawling. Drug names, ingredients and indications are
translated from Japanese by AI; the Japanese source text is kept on every record and each record is flagged
as translated.
"""

from __future__ import annotations

import io
import json
import re
from datetime import date, datetime, timedelta
from typing import Any

from .reg_sources import _finish

BASE = "https://www.pmda.go.jp"
INDEX_URL = BASE + "/review-services/drug-reviews/review-information/p-drugs/0010.html"
SOURCE = "PMDA 承認品目一覧（新医薬品）(Source: PMDA; table extracted, translated from Japanese and edited by Ikris)"
PREFIX = "PMDA-JP-"

# PMDA review divisions (分野) -> English
FIELD_EN = {
    "抗悪": "Anticancer drugs", "放射": "Radiopharmaceuticals", "エイズ": "Anti-HIV drugs", "ワクチン": "Vaccines",
    "血液": "Blood products", "体外診": "In vitro diagnostics", "バイオ品質": "Biologics (quality)",
    "再生": "Regenerative medicine", "第１": "Division 1 (gastrointestinal, dermatology, nephrology…)",
    "第２": "Division 2 (cardiovascular, haematology, Alzheimer, headache…)",
    "第３の１": "Division 3-1 (CNS, anaesthesia)", "第３の２": "Division 3-2 (ophthalmology, ENT)",
    "第４": "Division 4 (anti-infectives)", "第５": "Division 5 (urology, gynaecology, nutrition)",
    "第６の１": "Division 6-1 (respiratory, allergy, autoimmune)", "第６の２": "Division 6-2 (hormones, metabolic)",
}


def _clean(v: Any) -> str:
    return re.sub(r"[ \t\u3000]+", " ", str(v or "")).strip()


def year_pages(index_html: str) -> list[tuple[int, str]]:
    """[(fiscal_year, absolute url)] newest first, from the 新医薬品の承認品目一覧 index page."""
    found = {}
    for url, text in re.findall(r'href="(/review-services/drug-reviews/review-information/p-drugs/\d+\.html)"[^>]*>\s*([^<]{0,40})', index_html):
        m = re.search(r"(20\d\d)年度", text)
        if m:
            found[int(m.group(1))] = BASE + url
    return sorted(found.items(), reverse=True)


def xlsx_link(year_html: str) -> str | None:
    m = re.search(r'href="(/files/\d+\.xlsx)"', year_html)
    return BASE + m.group(1) if m else None


def parse_date(v: Any) -> str | None:
    """'2026.5.11', 'R8.9.16' (Reiwa), Excel serial 46342, or a datetime -> 'YYYY-MM-DD'."""
    if v in (None, ""):
        return None
    if isinstance(v, (datetime, date)):
        return v.strftime("%Y-%m-%d")
    s = _clean(v).replace("．", ".")
    if re.fullmatch(r"\d{5}(\.0)?", s):
        return (date(1899, 12, 30) + timedelta(days=int(float(s)))).strftime("%Y-%m-%d")
    m = re.fullmatch(r"(?:R|令和)\s*(\d{1,2})[.年/](\d{1,2})[.月/](\d{1,2})日?", s)
    if m:
        y, mo, d = 2018 + int(m.group(1)), int(m.group(2)), int(m.group(3))
        return date(y, mo, d).strftime("%Y-%m-%d")
    m = re.fullmatch(r"(20\d\d)[./-](\d{1,2})[./-](\d{1,2})", s)
    if m:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3))).strftime("%Y-%m-%d")
    return None


def _split_name(cell: str) -> tuple[str, list[str], str | None]:
    """'ウェイリズ錠400 mg\\n(サノフィ㈱、7011101037279)' -> ('ウェイリズ錠400 mg', [all product lines], 'サノフィ㈱')."""
    text = str(cell or "").strip()
    company = None
    m = re.search(r"[(（]([^()（）]*(?:[(（][^()（）]*[)）][^()（）]*)*)[)）]\s*$", text, re.S)
    if m:
        company = _clean(re.split(r"[、,]\s*\d{13}", m.group(1))[0]).rstrip("、, ") or None
        text = text[:m.start()]
    lines = [re.sub(r"^[①-⑳]\s*", "", _clean(x)) for x in text.split("\n") if _clean(x)]
    first = lines[0] if lines else ""
    return first, lines, company


def jp_rows(content: bytes, fiscal_year: int, page_url: str) -> list[dict[str, Any]]:
    """Raw approval rows (Japanese) from one fiscal-year Excel file."""
    import openpyxl

    wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    out: list[dict[str, Any]] = []
    for ws in wb.worksheets:
        field = None
        for r in ws.iter_rows(values_only=True):
            cells = list(r) + [None] * 7
            f, when, no, name, kind, ingredient, note = cells[:7]
            approved = parse_date(when)
            no = _clean(no)
            if not approved or not re.fullmatch(r"\d{1,4}", no or ""):
                continue
            field = _clean(f) or field
            first, lines, company = _split_name(name)
            if not first:
                continue
            note_s = str(note or "")
            kinds = [_clean(k).replace(" ", "") for k in str(kind or "").split("\n") if _clean(k)]
            out.append({
                "application_number": f"{PREFIX}{approved.replace('-', '')}-{no}",
                "fiscal_year": fiscal_year,
                "approval_date": approved,
                "no": no,
                "field": field,
                "brand_jp": first,
                "products_jp": lines[:12],
                "company_jp": company,
                "new_approval": any(k.startswith("承") for k in kinds),
                "ingredient_jp": _clean(str(ingredient or "").replace("\n", "")),
                "indication_jp": note_s.strip()[:3000],
                "orphan": "希少疾病用医薬品" in note_s,
                "sakigake": "先駆" in note_s,
                "off_label": "公知申請" in note_s,
                "new_ingredient": "新有効成分" in note_s,
                "page_url": page_url,
            })
    seen: dict[str, dict] = {}
    for row in out:
        seen.setdefault(row["application_number"], row)
    return list(seen.values())


TRANSLATE_SYSTEM = """You translate rows of Japan's official list of approved new drugs (PMDA / MHLW) into English.
Return ONLY JSON: {"rows": [{"id": ..., "brand_romaji": ..., "brand_international": ..., "form": ..., "ingredient": ...,
"company": ..., "indication": ..., "approval_type": ...}]}
Rules:
- brand_romaji: Hepburn romanisation of the brand part of the sales name only (no form or strength), capitalised,
  e.g. キイトルーダ点滴静注100 mg -> "Kiitoruda", ビクレンボ配合錠 -> "Bikurenbo".
- brand_international: the brand under which this SAME product (same active ingredient) is sold in the US or EU, only if
  the Japanese name is clearly that brand written in katakana (e.g. キイトルーダ -> "Keytruda"). A different product with
  a similar-sounding name is NOT the same brand. If unsure, null.
- form: the dosage form and strength in English, e.g. "Injection 100 mg", "Combination Tablets", "Tablets 50 mg".
- ingredient: the WHO INN in English, with the salt/hydrate in English (e.g. ゲムシタビン塩酸塩 -> "gemcitabine hydrochloride",
  ペムブロリズマブ（遺伝子組換え） -> "pembrolizumab (genetical recombination)"). Katakana does not distinguish b/v or r/l,
  so recall the published INN spelling instead of transliterating. Combinations separated by "/".
- company: the company's English name (e.g. 中外製薬㈱ -> "Chugai Pharmaceutical Co., Ltd.").
- indication: a faithful English translation of the disease/indication text ONLY (drop the trailing
  "…を効能・効果とする新有効成分含有医薬品" category phrase and the 【…】 tags).
- approval_type: short English for that trailing category phrase, e.g. "New active ingredient", "New indication",
  "New indication and dosage", "New combination", "New dosage form", "New route of administration".
- Translate only what is written. Do not add facts, dates, strengths or claims. If you are not sure of a value, use null.
"""


def translation_input(rows: list[dict[str, Any]]) -> str:
    return json.dumps([{"id": r["application_number"], "sales_name": r["brand_jp"], "ingredient": r["ingredient_jp"],
                        "company": r["company_jp"], "indication": r["indication_jp"][:1500]} for r in rows], ensure_ascii=False)


def parse_translation(content: str) -> dict[str, dict[str, Any]]:
    m = re.search(r"\{.*\}", content or "", re.S)
    if not m:
        return {}
    try:
        data = json.loads(m.group(0))
    except json.JSONDecodeError:
        return {}
    return {str(x.get("id")): x for x in data.get("rows") or [] if isinstance(x, dict) and x.get("id")}


def _s(v: Any) -> str | None:
    v = _clean(v) if v is not None else ""
    return v or None


def _skeleton(word: str) -> str:
    """Consonant skeleton that survives katakana: 'Herunekushiosu' and 'Hernexeos' both give 'rnks'."""
    w = (word or "").lower()
    for a, b in (("ph", "f"), ("th", "t"), ("sh", "s"), ("ch", "t"), ("ts", "t"), ("x", "ks"), ("c", "k"), ("q", "k"),
                 ("l", "r"), ("v", "b"), ("j", "g"), ("z", "s")):
        w = w.replace(a, b)
    w = re.sub(r"[^a-z]", "", w)
    w = re.sub(r"[aeiouyhw]", "", w)
    return re.sub(r"(.)\1+", r"\1", w)


def brand_like_romaji(romaji: str | None, brands: list[str] | None) -> str | None:
    """Among brands registered for the SAME molecule, the one that sounds like the romanised Japanese name."""
    from difflib import SequenceMatcher
    target = _skeleton(romaji or "")
    if len(target) < 3:
        return None
    best, score = None, 0.0
    for b in brands or []:
        sk = _skeleton(b)
        if len(sk) < 3:
            continue
        r = SequenceMatcher(None, target, sk).ratio()
        if r > score:
            best, score = b, r
    return best if score >= 0.75 else None


def resolve_names(en: dict[str, Any], check: dict[str, Any] | None, brand_jp: str = "") -> tuple[str | None, str | None, list[str]]:
    """Final English brand and ingredient after the database checks (see pmda_name_checks).
    The international brand is used only when it is registered for the same molecule; otherwise the romanised
    Japanese brand. A katakana b/v, r/l misspelling of a known INN is corrected."""
    check = check or {}
    notes: list[str] = []
    intl, romaji, form = _s(en.get("brand_international")), _s(en.get("brand_romaji")), _s(en.get("form"))
    ingredient = _s(en.get("ingredient"))
    base = romaji
    if intl and check.get("brand_same"):
        base = intl
    elif intl and check.get("brand_other"):
        notes.append(f"The AI suggested the brand '{intl}', which is registered for a different medicine; the Japanese name is romanised instead.")
    elif intl and not romaji:
        base = intl
    if base == romaji and romaji:
        inn_word = ((ingredient or "").split() or [""])[0]
        like = brand_like_romaji(romaji, list(check.get("brands") or []) + ([inn_word.capitalize()] if len(inn_word) > 3 else []))
        if like:
            base = like
            generic = like.lower() == ((ingredient or "").split() or [""])[0].lower()
            if generic and "BS" in brand_jp.upper():
                base += " BS"
            notes.append(f"Brand '{like}' taken from an existing record with the same ingredient (Japanese name romanised: {romaji}).")
            if generic and "「" in brand_jp and _s(en.get("company")):
                form = f"{form or ''} ({_s(en.get('company'))})".strip()
    if not base and _s(en.get("brand")):
        base = _s(en.get("brand"))
    brand = " ".join(x for x in (base, form) if x) or None
    fix = _s(check.get("inn_fix"))
    if fix and ingredient:
        notes.append(f"Ingredient spelling corrected from '{ingredient}' to '{fix}' (katakana does not distinguish b/v, r/l).")
        ingredient = fix
    return brand, ingredient, notes


def build_row(raw: dict[str, Any], en: dict[str, Any], model: str, check: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """fda_drugs row from a Japanese row and its English translation (None if the translation is unusable)."""
    brand, ingredient, notes = resolve_names(en, check, raw.get("brand_jp") or "")
    indication = _s(en.get("indication"))
    if not brand or not ingredient:
        return None
    tags = [t for t, on in (("Orphan drug", raw["orphan"]), ("SAKIGAKE", raw["sakigake"]),
                            ("Notification of off-label use", raw["off_label"])) if on]
    change = not raw["new_approval"]
    field_en = FIELD_EN.get(raw["field"] or "", raw["field"])
    flags = [
        f"Brand, ingredient and indication translated from Japanese by AI ({model}); check the PMDA source before relying on them.",
        f"Japanese source — 販売名: {' / '.join(raw['products_jp'][:4])}; 成分名: {raw['ingredient_jp']}; "
        f"会社名: {raw['company_jp'] or '—'}; 効能・効果等: {re.sub(r'\s+', ' ', raw['indication_jp'])[:600]}",
    ]
    flags += notes
    if change:
        flags.append("Partial change approval: a new indication, dosage or formulation for an already approved product.")
    if raw["off_label"]:
        flags.append("Approved after a notification of off-label use.")
    row = {
        "regulator": "PMDA",
        "application_number": raw["application_number"],
        "application_type": _s(en.get("approval_type")) or ("Partial change" if change else "New approval"),
        "drug_name": brand,
        "brand_name": brand,
        "generic_name": ingredient,
        "active_ingredient": ingredient,
        "manufacturer": _s(en.get("company")),
        "dosage_form": None,
        "strength": None,
        "route": None,
        "indication": indication,
        "pharm_class": [f"PMDA review category: {raw['field']} ({field_en})" if field_en != raw["field"] else f"PMDA review category: {raw['field']}"] if raw["field"] else [],
        "fda_status": "Approved (partial change)" if change else "Approved",
        "approval_date": raw["approval_date"],
        "latest_action_date": raw["approval_date"],
        "marketing_status": "; ".join(tags) or None,
        "label_set_id": None,
        "label_effective_date": None,
        "fda_source": SOURCE,
        "fda_source_url": raw["page_url"],
        "drugs_at_fda_url": raw["page_url"],
        "label_url": raw["page_url"],
        "review_flags": flags,
        "orphan": raw["orphan"],
    }
    return _finish(row, indication)

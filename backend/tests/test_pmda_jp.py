"""PMDA Japanese approval list: parsing, translation handling, de-duplication against the English list."""
import asyncio
import io

import openpyxl

from app.services import pmda_jp


def _xlsx(rows):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "承認品目11月分"
    ws.append(["承認品目一覧（新医薬品：2026年11月)"])
    ws.append([])
    ws.append(["分野", "承認日", "No.", "販売名", "承認", "成分名", "効能・効果等"])
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_dates_in_all_pmda_formats():
    assert pmda_jp.parse_date("2026.5.11") == "2026-05-11"
    assert pmda_jp.parse_date("R8.9.16") == "2026-09-16"      # Reiwa 8
    assert pmda_jp.parse_date("46342") == "2026-11-16"        # Excel serial
    assert pmda_jp.parse_date(46360) == "2026-12-04"
    assert pmda_jp.parse_date("分野") is None


def test_rows_from_the_japanese_excel():
    content = _xlsx([
        ["抗悪", "R8.11.16", "3", "ヘルネクシオス錠60 mg\n(日本ベーリンガーインゲルハイム㈱、1010701022853)", "一\u3000変", "ゾンゲルチニブ",
         "HER2遺伝子変異陽性の非小細胞肺癌を効能・効果とする新効能医薬品\n【希少疾病用医薬品】"],
        ["", "46360", "1", "ビクレンボ配合錠\n(ギリアド・サイエンシズ㈱、9010401102864)", "承\u3000認", "ビクテグラビルナトリウム／レナカパビルナトリウム",
         "HIV-1感染症を効能・効果とする新医療用配合剤"],
        ["", "", None, "\n", "", "", ""],
    ])
    rows = pmda_jp.jp_rows(content, 2026, "https://www.pmda.go.jp/x.html")
    assert [r["application_number"] for r in rows] == ["PMDA-JP-20261116-3", "PMDA-JP-20261204-1"]
    a, b = rows
    assert a["company_jp"] == "日本ベーリンガーインゲルハイム㈱" and a["orphan"] and not a["new_approval"]
    assert b["field"] == "抗悪"            # carried down from the row above
    assert b["new_approval"] and b["brand_jp"] == "ビクレンボ配合錠"


def test_year_pages_and_excel_link():
    html = ('<a href="/review-services/drug-reviews/review-information/p-drugs/0040.html">2026年度</a>'
            '<a href="/review-services/drug-reviews/review-information/p-drugs/0039.html">2025年度</a>')
    assert [fy for fy, _ in pmda_jp.year_pages(html)] == [2026, 2025]
    assert pmda_jp.xlsx_link('<a href="/files/000281578.xlsx">別表</a>') == "https://www.pmda.go.jp/files/000281578.xlsx"


def test_translated_row_keeps_japanese_source_and_is_flagged():
    raw = pmda_jp.jp_rows(_xlsx([["抗悪", "R8.11.16", "11", "ジャイパーカ錠 50 mg\n(日本イーライリリー㈱、3140001012176)", "一\u3000変",
                                   "ピルトブルチニブ", "慢性リンパ性白血病を効能・効果とする新効能医薬品"]]), 2026, "u")[0]
    en = pmda_jp.parse_translation('```json\n{"rows":[{"id":"PMDA-JP-20261116-11","brand_romaji":"Jaipaka",'
                                   '"brand_international":"Jaypirca","form":"Tablets 50 mg",'
                                   '"ingredient":"pirtobrutinib","company":"Eli Lilly Japan K.K.",'
                                   '"indication":"Chronic lymphocytic leukemia","approval_type":"New indication"}]}\n```')
    row = pmda_jp.build_row(raw, en["PMDA-JP-20261116-11"], "test-model", {"brand_same": True})
    assert row["drug_name"] == "Jaypirca Tablets 50 mg" and row["active_ingredient"] == "pirtobrutinib"
    assert row["fda_status"] == "Approved (partial change)" and row["approval_date"] == "2026-11-16"
    assert row["classification"]["department"] == "ONCOLOGY"
    assert any("translated from Japanese by AI" in f for f in row["review_flags"])
    assert any("ピルトブルチニブ" in f for f in row["review_flags"])       # original text kept
    assert "translated" in row["fda_source"]
    assert pmda_jp.build_row(raw, {"brand": None, "ingredient": "x"}, "m") is None   # nothing invented


def test_english_upload_reuses_the_japanese_record():
    from app.api.regulators import _reuse_jp_records

    class DB:
        async def rpc(self, fn, args):
            assert fn == "pmda_jp_matches"
            return [{"application_number": "PMDA-20261116-5-JAYPIRCA", "jp_application_number": "PMDA-JP-20261116-11"}]

    rows = [{"application_number": "PMDA-20261116-5-JAYPIRCA", "approval_date": "2026-11-16", "active_ingredient": "Pirtobrutinib"},
            {"application_number": "PMDA-20261116-6-OTHER", "approval_date": "2026-11-16", "active_ingredient": "x"}]
    asyncio.run(_reuse_jp_records(DB(), rows))
    assert [r["application_number"] for r in rows] == ["PMDA-JP-20261116-11", "PMDA-20261116-6-OTHER"]


def test_wrong_international_brand_is_not_used_and_inn_spelling_is_fixed():
    en = {"brand_romaji": "Bikurenbo", "brand_international": "Biktarvy", "form": "Combination Tablets",
          "ingredient": "bictegravir sodium/lenacapavir sodium"}
    brand, ingredient, notes = pmda_jp.resolve_names(en, {"brand_same": False, "brand_other": True})
    assert brand == "Bikurenbo Combination Tablets" and any("Biktarvy" in n for n in notes)
    # unknown brand (not in any data): romanised Japanese name, never a guess
    brand, _, _ = pmda_jp.resolve_names({"brand_romaji": "Ozeifuru", "brand_international": "Ozeyful", "form": "Tablets 0.5 mg",
                                         "ingredient": "x"}, {"brand_same": False, "brand_other": False})
    assert brand == "Ozeifuru Tablets 0.5 mg"
    _, ingredient, notes = pmda_jp.resolve_names({"brand_romaji": "Ozeifuru", "ingredient": "obepolexton"},
                                                 {"inn_fix": "oveporexton"})
    assert ingredient == "oveporexton" and any("corrected" in n for n in notes)


def test_cut_off_ai_reply_is_retried_in_smaller_calls(monkeypatch):
    import json as _json
    from app.api import regulators

    calls = []

    async def fake_chat(system, user, max_tokens=1200):
        ids = [r["id"] for r in _json.loads(user)]
        calls.append(ids)
        if len(calls) == 1:
            return '{"rows": [{"id": "%s", "ingredient": "a"}' % ids[0], None, "m"   # cut off: invalid JSON
        return _json.dumps({"rows": [{"id": i, "ingredient": "x"} for i in ids]}), None, "m"

    monkeypatch.setattr(regulators, "_chat", fake_chat)
    batch = [{"application_number": f"PMDA-JP-20261116-{n}", "brand_jp": "b", "ingredient_jp": "i", "company_jp": None,
              "indication_jp": "x"} for n in range(5)]
    content, _model = asyncio.run(regulators._translate(batch))
    got = pmda_jp.parse_translation(content)
    assert len(got) == 5 and [len(c) for c in calls] == [5, 3, 2]


def test_romanised_name_is_replaced_by_the_same_molecule_brand_that_sounds_alike():
    en = {"brand_romaji": "Herunekushiosu", "brand_international": None, "form": "Tablets 60 mg", "ingredient": "zongertinib"}
    brand, _, notes = pmda_jp.resolve_names(en, {"brands": ["Hernexeos"]})
    assert brand == "Hernexeos Tablets 60 mg" and notes
    # a same-molecule brand that does not sound alike is not used (the INN is, because the name is the INN)
    brand, _, _ = pmda_jp.resolve_names({"brand_romaji": "Usutekinumabu", "form": "Injection", "ingredient": "ustekinumab"},
                                        {"brands": ["Stelara"]})
    assert brand == "Ustekinumab Injection"
    brand, _, _ = pmda_jp.resolve_names({"brand_romaji": "Ozeifuru", "form": "Tablets", "ingredient": "oveporexton"},
                                        {"brands": ["Stelara"]})
    assert brand == "Ozeifuru Tablets"


def test_biosimilar_and_branded_generic_keep_their_markers():
    en = {"brand_romaji": "Usutekinumabu", "form": "Subcutaneous Injection 45 mg Syringe", "ingredient": "ustekinumab (genetical recombination)",
          "company": "Meiji Seika Pharma Co., Ltd."}
    brand, _, _ = pmda_jp.resolve_names(en, {"brands": ["Ustekinumab", "Stelara"]}, "ウステキヌマブBS皮下注45 mgシリンジ「明治」")
    assert brand == "Ustekinumab BS Subcutaneous Injection 45 mg Syringe (Meiji Seika Pharma Co., Ltd.)"


def test_generic_named_product_uses_the_inn_not_romaji():
    en = {"brand_romaji": "Pegufirugurasuchimu", "form": "Subcutaneous Injection 3.6 mg", "ingredient": "pegfilgrastim (genetical recombination)",
          "company": "GC Biopharma"}
    brand, _, _ = pmda_jp.resolve_names(en, {"brands": ["Neulasta"]}, "ペグフィルグラスチムBS皮下注3.6 mg「GRP」")
    assert brand.startswith("Pegfilgrastim BS Subcutaneous Injection 3.6 mg")

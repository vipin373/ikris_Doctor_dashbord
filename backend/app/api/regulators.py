"""EMA and PMDA drug imports into the shared drug-communication pipeline.

After import, the rows are classified (same classifier as FDA), checked against the
CDSCO lists of drugs approved in India, and then appear in the EMA / PMDA workspaces
with the same doctor matching, templates, campaigns and sending as FDA.
"""

from __future__ import annotations

import asyncio
import os
import json
import time
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel

from ..core.security import CurrentUser, require_admin
from ..core.supabase import PostgREST
from ..services import cdsco_service, pmda_jp, reg_sources
from ..services.ai_message_service import _chat
from ..services.whatsapp_service import ProviderNotConfigured
from ..services.audit import audit
from ..services.regulators import INFO

router = APIRouter(prefix="/api/reg", tags=["regulators"])
WRITE_BATCH = 150
PMDA_PAGES_PER_CALL = 30
MAX_UPLOAD = 20 * 1024 * 1024


async def _write(db: PostgREST, rows: list[dict]) -> dict[str, int]:
    totals = {"new": 0, "updated": 0, "unchanged": 0}
    sem = asyncio.Semaphore(3)

    async def one(batch):
        async with sem:
            return await db.rpc("fda_sync_write", {"p_token": "", "p_drugs": batch, "p_source_last_updated": None})

    for res in await asyncio.gather(*(one(rows[i:i + WRITE_BATCH]) for i in range(0, len(rows), WRITE_BATCH))):
        for k in totals:
            totals[k] += int(res.get(k) or 0)
    return totals


async def _india_check(db: PostgREST, regulator: str) -> Any:
    """Ingredient keys for this regulator's drugs, then the CDSCO match (same rules as FDA)."""
    drugs = await db.select_all("fda_drugs", [("select", "application_number,active_ingredient,generic_name"),
                                              ("regulator", f"eq.{regulator}")])
    if drugs:
        await cdsco_service.backfill_keys(lambda fn, rows: db.rpc(fn, {"p_token": "", "p_rows": rows}), drugs)
    return await db.rpc("fda_match_india", {"p_token": ""})


async def _run_start(db: PostgREST, regulator: str) -> str:
    return await db.rpc("fda_sync_run_save", {"p_token": "", "p_run": {"mode": "FULL", "trigger": "MANUAL", "regulator": regulator}})


async def _run_update(db: PostgREST, run_id: str, **fields) -> None:
    await db.rpc("fda_sync_run_save", {"p_token": "", "p_run": {"id": run_id, **fields}})


# ------------------------------------------------------------------ EMA
async def _ema(request: Request, user: CurrentUser, content: bytes | None) -> dict:
    db = user.db()
    run_id = await _run_start(db, "EMA")
    try:
        if content is None:
            async with httpx.AsyncClient(timeout=httpx.Timeout(40, connect=10), follow_redirects=True,
                                         headers={"User-Agent": "IKRIS-Doctor-Connect/1.0"}) as c:
                r = await c.get(reg_sources.EMA_FILE_URL)
            if r.status_code == 429:
                raise HTTPException(502, "EMA asked us to slow down. Try again in an hour, or download the 'Medicines' "
                                         "Excel file from the EMA website and upload it here.")
            r.raise_for_status()
            content = r.content
        rows, skipped = reg_sources.ema_rows(content)
        counts = await _write(db, rows)
        india = await _india_check(db, "EMA")
    except HTTPException as exc:
        await _run_update(db, run_id, status="FAILED", finished=True, errors=[exc.detail])
        raise
    except Exception as exc:  # noqa: BLE001 - shown to the admin and kept on the run
        await _run_update(db, run_id, status="FAILED", finished=True, errors=[str(exc)[:300]])
        raise HTTPException(502, f"EMA import failed: {exc}") from exc
    await _run_update(db, run_id, status="PARTIAL" if skipped else "SUCCESS", finished=True, fetched=len(rows),
                      errors=[f"{s['name']}: {s['error']}" for s in skipped[:50]], **counts)
    await audit("EMA drug import", user, "fda_sync_runs", run_id, {**counts, "india": india}, request)
    return {"run_id": run_id, "done": True, "fetched": len(rows), **counts, "skipped": len(skipped), "india": india,
            "credit": INFO["EMA"]["source_terms"]}


@router.post("/ema/sync")
async def ema_sync(request: Request, user: CurrentUser = Depends(require_admin)):
    return await _ema(request, user, None)


@router.post("/ema/upload")
async def ema_upload(request: Request, file: UploadFile = File(...), user: CurrentUser = Depends(require_admin)):
    content = await file.read(MAX_UPLOAD + 1)
    if len(content) > MAX_UPLOAD:
        raise HTTPException(413, "File too large")
    return await _ema(request, user, content)


# ------------------------------------------------------------------ PMDA (admin uploads the PDF; no automated download)
@router.post("/pmda/upload")
async def pmda_upload(
    request: Request,
    file: UploadFile = File(...),
    start: int = Form(2, ge=0),
    run_id: str | None = Form(None),
    user: CurrentUser = Depends(require_admin),
):
    """Reads PMDA_PAGES_PER_CALL pages per call. Call again with `start = next` and the same run_id until done."""
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "File too large")
    if not data.startswith(b"%PDF"):
        raise HTTPException(400, "Upload the PMDA 'List of Approved Products' PDF.")
    db = user.db()
    try:
        pages = reg_sources.pmda_page_count(data)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(400, f"Could not read the PDF: {exc}") from exc
    if not run_id:
        run_id = await _run_start(db, "PMDA")
    end = min(pages, max(start, 2) + PMDA_PAGES_PER_CALL)
    try:
        rows, problems = await asyncio.to_thread(reg_sources.pmda_rows, data, max(start, 2), end)
    except Exception as exc:  # noqa: BLE001
        await _run_update(db, run_id, status="FAILED", finished=True, errors=[f"Pages {start + 1}-{end}: {exc}"[:300]])
        raise HTTPException(400, f"This does not look like the PMDA approved products list ({exc}).") from exc
    if start <= 2 and end >= pages and not rows:
        await _run_update(db, run_id, status="FAILED", finished=True, errors=["No approval rows found in the PDF"])
        raise HTTPException(400, "No approval rows were found. Upload the PMDA 'List of Approved Products' PDF.")
    if rows:
        await _reuse_jp_records(db, rows)
    counts = await _write(db, rows) if rows else {"new": 0, "updated": 0, "unchanged": 0}
    done = end >= pages
    fields: dict[str, Any] = {**counts, "fetched": len(rows)}
    if problems:
        fields["errors"] = [f"{p['name'][:80]}: {p['error']}" for p in problems[:50]]
    india = None
    if done:
        india = await _india_check(db, "PMDA")
        await _run_update(db, run_id, **fields)
        runs, _ = await db.select("fda_sync_runs", {"id": f"eq.{run_id}", "select": "errors,new_count,updated_count,unchanged_count,fetched_count"})
        has_errors = bool(runs and runs[0].get("errors"))
        await _run_update(db, run_id, status="PARTIAL" if has_errors else "SUCCESS", finished=True)
        await audit("PMDA drug import", user, "fda_sync_runs", run_id, {"pages": pages, "india": india, **(runs[0] if runs else {})}, request)
    else:
        await _run_update(db, run_id, **fields)
    return {"run_id": run_id, "done": done, "next": end, "pages": pages, **counts, "rows": len(rows),
            "problems": len(problems), "india": india, "credit": INFO["PMDA"]["source_terms"]}


# ------------------------------------------------------------------ PMDA Japanese approval list (Admin button)
PMDA_WEB_COOLDOWN = timedelta(minutes=10)   # PMDA: keep downloads to the minimum necessary
PMDA_WEB_BATCH = 6                          # rows per AI translation call
PMDA_WEB_START_ANOTHER = 10.0               # seconds; a new batch starts only within this time (60 s function limit)
UA = {"User-Agent": "IKRIS-Doctor-Connect/1.0 (admin-triggered, one list download; medicine.access@ikrispharmanetwork.com)"}


async def _reuse_jp_records(db: PostgREST, rows: list[dict]) -> None:
    """An English-list row updates the translated Japanese-list record of the same approval (date + molecule)."""
    try:
        found = await db.rpc("pmda_jp_matches", {"p_rows": [
            {"application_number": r["application_number"], "approval_date": r.get("approval_date"),
             "active_ingredient": r.get("active_ingredient")} for r in rows]})
    except Exception:  # noqa: BLE001 - only a de-duplication aid
        return
    taken: set[str] = set()
    jp_for = {f["application_number"]: f["jp_application_number"] for f in found or []}
    for r in rows:
        jp = jp_for.get(r["application_number"])
        if jp and jp not in taken:
            taken.add(jp)
            r["application_number"] = jp


class PmdaWebIn(BaseModel):
    run_id: str | None = None


async def _pmda_download() -> list[dict]:
    """Index page -> current and previous fiscal-year pages -> their Excel files (5 requests, 1 s apart)."""
    rows: list[dict] = []
    async with httpx.AsyncClient(timeout=httpx.Timeout(30, connect=10), follow_redirects=True, headers=UA) as c:
        r = await c.get(pmda_jp.INDEX_URL)
        r.raise_for_status()
        years = pmda_jp.year_pages(r.text)[:2]
        if not years:
            raise HTTPException(502, "Could not find the yearly approval lists on the PMDA page. The page layout may have changed.")
        for fy, url in years:
            await asyncio.sleep(1)
            page = await c.get(url)
            page.raise_for_status()
            link = pmda_jp.xlsx_link(page.text)
            if not link:
                continue
            await asyncio.sleep(1)
            x = await c.get(link)
            x.raise_for_status()
            rows += await asyncio.to_thread(pmda_jp.jp_rows, x.content, fy, url)
    return rows


async def _pmda_web_start(db: PostgREST) -> dict:
    last, _ = await db.select("fda_sync_runs", [("regulator", "eq.PMDA"), ("mode", "eq.INCREMENTAL"),
                                                ("select", "id,status,started_at,cursor"), ("order", "started_at.desc"), ("limit", "1")])
    if last:
        started = datetime.fromisoformat(str(last[0]["started_at"]).replace("Z", "+00:00"))
        age = datetime.now(timezone.utc) - started
        if last[0]["status"] == "RUNNING" and age < timedelta(hours=6) and (last[0].get("cursor") or {}).get("pending"):
            return {"run_id": last[0]["id"], "done": False, "resumed": True, "remaining": len(last[0]["cursor"]["pending"])}
        if age < PMDA_WEB_COOLDOWN:
            wait = int((PMDA_WEB_COOLDOWN - age).total_seconds() // 60) + 1
            raise HTTPException(429, f"PMDA asks that downloads be kept to a minimum. The list was read {int(age.total_seconds() // 60)} min ago; "
                                     f"try again in {wait} min.")
    run_id = await db.rpc("fda_sync_run_save", {"p_token": "", "p_run": {"mode": "INCREMENTAL", "trigger": "MANUAL", "regulator": "PMDA"}})
    try:
        rows = await _pmda_download()
    except HTTPException as exc:
        await _run_update(db, run_id, status="FAILED", finished=True, errors=[exc.detail])
        raise
    except Exception as exc:  # noqa: BLE001
        await _run_update(db, run_id, status="FAILED", finished=True, errors=[f"PMDA download: {exc}"[:300]])
        raise HTTPException(502, f"Could not read the PMDA approval list: {exc}") from exc
    stored = await db.select_all("fda_drugs", [("select", "application_number"), ("regulator", "eq.PMDA"),
                                               ("application_number", f"like.{pmda_jp.PREFIX}*")])
    have = {r["application_number"] for r in stored}
    english, _ = await db.select("fda_drugs", [("select", "approval_date"), ("regulator", "eq.PMDA"),
                                               ("application_number", f"not.like.{pmda_jp.PREFIX}*"),
                                               ("approval_date", "not.is.null"), ("order", "approval_date.desc"), ("limit", "1")])
    cutoff = english[0]["approval_date"] if english else "1900-01-01"
    pending = sorted((r for r in rows if r["application_number"] not in have and r["approval_date"] > cutoff),
                     key=lambda r: (r["approval_date"], r["application_number"]), reverse=True)
    cursor = {"pending": pending, "found": len(rows), "english_until": cutoff, "failed": []}
    if not pending:
        await _run_update(db, run_id, status="SUCCESS", finished=True, fetched=len(rows), unchanged=len(rows), cursor=cursor)
        return {"run_id": run_id, "done": True, "found": len(rows), "remaining": 0, "new": 0, "updated": 0, "unchanged": len(rows),
                "english_until": cutoff}
    await _run_update(db, run_id, fetched=len(rows), cursor=cursor)
    return {"run_id": run_id, "done": False, "found": len(rows), "remaining": len(pending), "english_until": cutoff}


async def _translate(batch: list[dict]) -> tuple[str, str]:
    """AI translation of a batch; rows missing from a cut-off or malformed reply are retried in smaller calls.
    Returns (combined JSON text, model)."""
    started = time.monotonic()
    content, _usage, model = await _chat(pmda_jp.TRANSLATE_SYSTEM, pmda_jp.translation_input(batch), max_tokens=4000)
    got = pmda_jp.parse_translation(content)
    missing = [r for r in batch if not (got.get(r["application_number"]) or {}).get("ingredient")]
    for i in range(0, len(missing), 3):
        if time.monotonic() - started > 25:   # stay inside the 60 s function limit; the rest is reported as not translated
            break
        part = missing[i:i + 3]
        try:
            more, _u, model = await _chat(pmda_jp.TRANSLATE_SYSTEM, pmda_jp.translation_input(part), max_tokens=2500)
            got.update(pmda_jp.parse_translation(more))
        except ProviderNotConfigured:
            raise
        except Exception:  # noqa: BLE001 - those rows are reported as not translated
            pass
    return json.dumps({"rows": list(got.values())}, ensure_ascii=False), model


async def _translate_checks(db: PostgREST, content: str, errors: list[str]) -> tuple[dict, dict]:
    english = pmda_jp.parse_translation(content)
    checks: dict[str, dict] = {}
    try:
        found = await db.rpc("pmda_name_checks", {"p_rows": [
            {"id": k, "brand": v.get("brand_international") or "", "ingredient": v.get("ingredient") or ""}
            for k, v in english.items()]})
        checks = {c["id"]: c for c in found or []}
    except Exception as exc:  # noqa: BLE001 - without the check, only romanised brands are used
        errors.append(f"Name check unavailable: {str(exc)[:80]}")
        english = {k: {**v, "brand_international": None} for k, v in english.items()}
    return english, checks


async def _pmda_web_continue(db: PostgREST, run_id: str, request: Request, user: CurrentUser) -> dict:
    runs, _ = await db.select("fda_sync_runs", {"id": f"eq.{run_id}", "regulator": "eq.PMDA", "select": "id,status,cursor"})
    if not runs or runs[0]["status"] != "RUNNING":
        raise HTTPException(404, "This PMDA sync is not running. Start it again.")
    cursor = runs[0]["cursor"] or {}
    pending: list[dict] = cursor.get("pending") or []
    failed: list[str] = cursor.get("failed") or []
    counts = {"new": 0, "updated": 0, "unchanged": 0}
    errors: list[str] = []
    started = time.monotonic()
    while pending and time.monotonic() - started < PMDA_WEB_START_ANOTHER:
        batch, pending = pending[:PMDA_WEB_BATCH], pending[PMDA_WEB_BATCH:]
        try:
            content, model = await _translate(batch)
        except ProviderNotConfigured as exc:
            await _run_update(db, run_id, status="FAILED", finished=True, errors=[str(exc)])
            raise HTTPException(503, "AI translation is not configured on the server (OPENROUTER_API_KEY).") from exc
        except Exception as exc:  # noqa: BLE001 - this batch is skipped, the rest continues
            errors += [f"{r['brand_jp']} ({r['approval_date']}): translation failed ({str(exc)[:80]})" for r in batch]
            failed += [r["application_number"] for r in batch]
            continue
        english, checks = await _translate_checks(db, content, errors)
        rows = []
        for raw in batch:
            row = pmda_jp.build_row(raw, english.get(raw["application_number"]) or {}, model, checks.get(raw["application_number"]))
            if row:
                rows.append(row)
            else:
                failed.append(raw["application_number"])
                errors.append(f"{raw['brand_jp']} ({raw['approval_date']}): no usable English translation")
        if rows:
            got = await _write(db, rows)
            for k in counts:
                counts[k] += int(got.get(k) or 0)
    cursor.update(pending=pending, failed=failed)
    fields: dict[str, Any] = {**counts, "cursor": cursor}
    if errors:
        fields["errors"] = errors[:50]
    india = None
    if not pending:
        india = await _india_check(db, "PMDA")
        fields.update(status="PARTIAL" if failed else "SUCCESS", finished=True)
    await _run_update(db, run_id, **fields)
    if not pending:
        await audit("PMDA web sync (Japanese approval list)", user, "fda_sync_runs", run_id,
                    {"found": cursor.get("found"), "failed": len(failed), "india": india}, request)
    return {"run_id": run_id, "done": not pending, "remaining": len(pending), **counts, "failed": len(failed),
            "errors": errors[:5], "india": india}


@router.post("/pmda/web-sync")
async def pmda_web_sync(body: PmdaWebIn, request: Request, user: CurrentUser = Depends(require_admin)):
    """Admin button: read PMDA's Japanese list of approved new drugs and add the approvals newer than the English list.
    First call downloads and returns a run_id; call again with that run_id until done (AI translation in batches)."""
    if os.environ.get("VERCEL_ENV") == "preview":
        raise HTTPException(409, "This is the test site, which shares the live database: the PMDA sync would add the records to the "
                                 "live dashboard too. It runs on the live site once the change is released.")
    db = user.db()
    if not body.run_id:
        return await _pmda_web_start(db)
    return await _pmda_web_continue(db, body.run_id, request, user)


class PmdaPreviewIn(BaseModel):
    rows: list[dict[str, Any]]


@router.post("/pmda/translate-preview")
async def pmda_translate_preview(body: PmdaPreviewIn, user: CurrentUser = Depends(require_admin)):
    """Translate and check up to 8 Japanese-list rows (as parsed by pmda_jp.jp_rows) and return the records
    that would be written. Writes nothing and downloads nothing; for reviewing a sync before it is saved."""
    batch = body.rows[:8]
    need = {"application_number", "approval_date", "brand_jp", "products_jp", "company_jp", "ingredient_jp", "indication_jp",
            "new_approval", "orphan", "sakigake", "off_label", "field", "page_url"}
    if not batch or any(not need <= set(r) for r in batch):
        raise HTTPException(400, "Send rows as produced by the PMDA list parser.")
    try:
        content, model = await _translate(batch)
    except ProviderNotConfigured as exc:
        raise HTTPException(503, "AI translation is not configured on the server (OPENROUTER_API_KEY).") from exc
    errors: list[str] = []
    english, checks = await _translate_checks(user.db(), content, errors)
    out = []
    for raw in batch:
        en = english.get(raw["application_number"]) or {}
        row = pmda_jp.build_row(raw, en, model, checks.get(raw["application_number"]))
        out.append({"application_number": raw["application_number"], "raw": {k: raw[k] for k in ("brand_jp", "ingredient_jp", "company_jp")},
                    "ai": en, "check": checks.get(raw["application_number"]), "row": row})
    return {"model": model, "items": out, "errors": errors}

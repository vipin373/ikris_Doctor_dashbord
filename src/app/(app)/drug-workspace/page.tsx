"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BookOpen, ExternalLink, Headphones, Link2, Loader2, Mail, MessageCircle, PenLine, Pill, Search, Send, Sparkles, Star } from "lucide-react";
import { toast } from "sonner";
import { CampaignReview, generateAll } from "@/components/fda/review";
import { TemplateSelect } from "@/components/fda/single";
import { Chip } from "@/components/kol";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, PageHeader, Skeleton } from "@/components/ui/misc";
import { ListenBar } from "@/components/voice";
import { api } from "@/lib/api";
import { AREA_LABEL, fdaDate, INDIA_LABEL, type FdaDrug } from "@/lib/fda";
import { RegulatorProvider, type RegulatorCode } from "@/lib/regulator";
import type { RemindersResponse } from "@/lib/scheduler";
import { cn } from "@/lib/utils";
import { Textarea } from "@/components/ui/input";
import {
  approvals, displayName, emailHtml, emailSubject, groupKey, listenScript, readUrl, whatsappText,
  type DrugGroup, type KolOptions,
} from "@/lib/kol-template";

type Mode = "auto" | "url" | "name";
type Reg = "ALL" | RegulatorCode;
type MsgTab = "WHATSAPP" | "EMAIL";
const REGS: RegulatorCode[] = ["FDA", "EMA", "PMDA"];

async function searchDrugs(q: string, reg: Reg, sort: "newest" | "name" = "newest"): Promise<FdaDrug[]> {
  const regs = reg === "ALL" ? REGS : [reg];
  const res = await Promise.all(regs.map((r) =>
    api.get<{ items: FdaDrug[] }>("/fda/drugs", { q: q || undefined, regulator: r, india: "all", sort, page_size: q ? 15 : 10 })
      .then((x) => x.items.map((d) => ({ ...d, regulator: d.regulator ?? r })))
      .catch(() => [] as FdaDrug[])));
  return res.flat().sort((a, b) => (b.approval_date ?? "").localeCompare(a.approval_date ?? "")).slice(0, 15);
}

const REG_ORDER: Record<string, number> = { FDA: 0, EMA: 1, PMDA: 2 };
function groupDrugs(items: FdaDrug[]): DrugGroup[] {
  const m = new Map<string, FdaDrug[]>();
  items.forEach((d) => { const k = groupKey(d); m.set(k, [...(m.get(k) ?? []), d]); });
  return [...m.entries()].map(([key, recs]) => {
    const byReg = new Map<string, FdaDrug>();
    recs.forEach((r) => { const c = r.regulator ?? "FDA"; if (!byReg.has(c)) byReg.set(c, r); });
    const records = [...byReg.values()].sort((a, b) => REG_ORDER[a.regulator ?? "FDA"] - REG_ORDER[b.regulator ?? "FDA"]);
    return { key, primary: records[0], records };
  });
}

/** Finds the same molecule in the other regulators' data, so one card shows FDA + EMA + PMDA together. */
function useMerged(g: DrugGroup | null): DrugGroup | null {
  const missing = g ? REGS.filter((r) => !g.records.some((x) => (x.regulator ?? "FDA") === r)) : [];
  const generic = g ? g.key : "";
  const sib = useQuery({
    queryKey: ["drug-siblings", g?.key, missing.join(",")],
    enabled: !!g && missing.length > 0 && generic.length > 2,
    staleTime: 300_000,
    queryFn: async () => (await Promise.all(missing.map((r) =>
      api.get<{ items: FdaDrug[] }>("/fda/drugs", { q: generic, regulator: r, india: "all", sort: "newest", page_size: 10 })
        .then((x) => x.items.map((d) => ({ ...d, regulator: d.regulator ?? r })).filter((d) => groupKey(d) === g!.key).slice(0, 1))
        .catch(() => [] as FdaDrug[])))).flat(),
  });
  const base = React.useMemo(() => {
    if (!g) return null;
    const extra = sib.data ?? [];
    const records = [...g.records, ...extra].sort((a, b) => REG_ORDER[a.regulator ?? "FDA"] - REG_ORDER[b.regulator ?? "FDA"]);
    return { ...g, records };
  }, [g, sib.data]);
  // List rows carry only summary columns; load the full record (indication, dosage, class) for each regulator.
  const ids = base?.records.map((r) => r.id) ?? [];
  const full = useQuery({
    queryKey: ["drug-full", ids.join(",")],
    enabled: ids.length > 0,
    staleTime: 300_000,
    queryFn: async () => Promise.all(ids.map((id) => api.get<{ drug: FdaDrug }>(`/fda/drugs/${id}`).then((x) => x.drug).catch(() => null))),
  });
  return React.useMemo(() => {
    if (!base) return null;
    const byId = new Map((full.data ?? []).filter(Boolean).map((d) => [d!.id, d!]));
    const records = base.records.map((r) => ({ ...r, ...(byId.get(r.id) ?? {}), regulator: r.regulator ?? byId.get(r.id)?.regulator }));
    return { ...base, records, primary: records[0] };
  }, [base, full.data]);
}

function sourceUrl(d: FdaDrug) {
  return d.drugs_at_fda_url || d.fda_source_url || d.label_url || null;
}
function dosage(d: FdaDrug) {
  return [d.dosage_form, d.route, d.strength].filter(Boolean).join(" · ") || null;
}
function mechanism(d: FdaDrug) {
  return d.pharm_class?.length ? d.pharm_class.join("; ") : null;
}
function title(d: FdaDrug) {
  return d.generic_name || d.active_ingredient || d.drug_name;
}
function areaOf(d: FdaDrug) {
  const a = d.therapeutic_areas?.[0] ?? d.department;
  return a ? AREA_LABEL[a] ?? a : d.therapeutic_area;
}

export default function DrugWorkspacePage() {
  const qc = useQueryClient();
  const [mode, setMode] = React.useState<Mode>("auto");
  const [reg, setReg] = React.useState<Reg>("ALL");
  const [q, setQ] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [nm, setNm] = React.useState({ name: "", brand: "", spec: "" });
  const [groups, setGroups] = React.useState<DrugGroup[]>([]);
  const [idx, setIdx] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [heading, setHeading] = React.useState("");
  const [tab, setTab] = React.useState<MsgTab>("WHATSAPP");
  const [templates, setTemplates] = React.useState<Record<string, string>>({});
  const [tplMode, setTplMode] = React.useState<"AUTO" | "SAVED">("AUTO");
  const [disclaimer, setDisclaimer] = React.useState("");
  const [guideline, setGuideline] = React.useState("");
  const [waEdit, setWaEdit] = React.useState<string | null>(null);
  const [subjEdit, setSubjEdit] = React.useState<string | null>(null);
  const [dueOnly, setDueOnly] = React.useState(false);
  const [audience, setAudience] = React.useState<"SCHEDULED" | "ONCOLOGY" | "HEMATOLOGY" | "RARE_DISEASE">("SCHEDULED");
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [campaignId, setCampaignId] = React.useState<string | null>(null);

  const group = useMerged(groups[idx] ?? null);
  const drug = group?.primary ?? null;
  const kolOpts: KolOptions = React.useMemo(() => ({
    disclaimer, guideline, signature: "Team Ikris Pharma Network",
    origin: typeof window !== "undefined" ? window.location.origin : "",
  }), [disclaimer, guideline]);
  // Email: the regulatory-update format, built on the server from the records (primary first); the doctor's
  // name and hospital stay as {{doctor_name}} / {{#hospital_name}}…{{/hospital_name}} and are filled per doctor.
  const emailIds = React.useMemo(() => group ? [group.primary.id, ...group.records.map((r) => r.id).filter((i) => i !== group.primary.id)] : [], [group]);
  const notes = React.useDeferredValue(`${guideline}\u0000${disclaimer}`);
  const { data: email, isFetching: emailLoading } = useQuery({
    queryKey: ["drug-email", emailIds, notes],
    queryFn: () => api.post<{ subject: string; html: string }>("/fda/drug-email", {
      drug_ids: emailIds.slice(0, 5), guideline: guideline || null, disclaimer: disclaimer || null,
    }),
    enabled: emailIds.length > 0,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
  });
  const auto = React.useMemo(() => group ? {
    subject: email?.subject ?? emailSubject(group), html: email?.html ?? "", wa: whatsappText(group, kolOpts), listen: listenScript(group, kolOpts),
  } : null, [group, kolOpts, email]);
  React.useEffect(() => { setWaEdit(null); setSubjEdit(null); }, [group?.key]);
  const autoMode = tplMode === "AUTO";
  const ready = autoMode ? !!auto : !!templates[`${drug?.regulator ?? "FDA"}:${tab}`];
  const regCode = (drug?.regulator ?? "FDA") as RegulatorCode;
  const tplKey = `${regCode}:${tab}`;
  const templateId = templates[tplKey] ?? "";

  const reminders = useQuery({ queryKey: ["sched-reminders"], queryFn: () => api.get<RemindersResponse>("/scheduler/reminders") });
  const recipients = React.useMemo(() => {
    const r = reminders.data;
    if (!r) return [];
    return r.items.filter((x) => x.status === "PENDING" && x.channels.includes(tab) && (!dueOnly || x.due_date <= r.today));
  }, [reminders.data, tab, dueOnly]);
  const aud = useQuery({
    queryKey: ["fda-audience", audience, tab],
    enabled: audience !== "SCHEDULED",
    queryFn: () => api.get<{ doctor_ids: string[]; ready: number; no_contact: number; not_eligible: number; total: number }>("/fda/audience", { area: audience, channel: tab }),
  });
  const doctorIds = audience === "SCHEDULED" ? [...new Set(recipients.map((r) => r.doctor_id))] : aud.data?.doctor_ids ?? [];
  const audienceLabel = { SCHEDULED: "scheduled", ONCOLOGY: "Oncology", HEMATOLOGY: "Hematology", RARE_DISEASE: "Rare Disease" }[audience];

  const run = async (fn: () => Promise<FdaDrug[]>, label: string, emptyNote: string) => {
    setLoading(true); setNote(null); setHeading(label);
    try {
      const items = groupDrugs(await fn());
      setGroups(items); setIdx(0);
      if (!items.length) setNote(emptyNote);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Search failed");
    } finally {
      setLoading(false);
    }
  };

  const latest = () => run(() => searchDrugs("", reg), `Latest ${reg === "ALL" ? "FDA · EMA · PMDA" : reg} approvals`, "No approvals in your data yet.");
  const autoSearch = () => q.trim() && run(() => searchDrugs(q.trim(), reg), `Results for “${q.trim()}”`, `“${q.trim()}” is not in your ${reg === "ALL" ? "FDA / EMA / PMDA" : reg} data.`);
  const fromUrl = () => url.trim() && run(async () => {
    const r = await api.post<{ items: FdaDrug[]; note: string | null }>("/scheduler/drug-from-url", { url: url.trim() });
    if (r.note) setNote(r.note);
    return r.items;
  }, "Matched from the link", "No drug in your data matches this link. Try the drug name instead.");
  const byName = () => nm.name.trim() && run(async () => {
    let items = await searchDrugs(nm.name.trim(), reg, "name");
    if (nm.brand.trim()) {
      const b = nm.brand.trim().toLowerCase();
      const withBrand = items.filter((d) => (d.brand_name ?? "").toLowerCase().includes(b));
      if (withBrand.length) items = withBrand;
    }
    if (nm.spec.trim()) {
      const s = nm.spec.trim().toLowerCase();
      const inArea = items.filter((d) => [areaOf(d), d.indication, d.therapeutic_area].join(" ").toLowerCase().includes(s));
      if (inArea.length) items = inArea;
    }
    return items;
  }, `Results for “${nm.name.trim()}”`, `“${nm.name.trim()}” is not in your data. Add it through the FDA / EMA / PMDA sync or Import first.`);

  const send = async () => {
    if (!drug || !ready || !doctorIds.length || !group) return;
    setBusy("Creating the campaign…");
    try {
      const res = await api.post<{ campaign: { id: string }; counts: { pending: number; skipped: number } }>("/campaigns", {
        name: `Scheduled: ${title(drug)} (${regCode} ${tab === "WHATSAPP" ? "WhatsApp" : "Email"}${autoMode ? " · auto template" : ""})`.slice(0, 200),
        mode: "BULK", objective: null, channel: tab, message_method: autoMode ? "MANUAL" : "TEMPLATE", drug_mode: "MANUAL",
        drug_id: drug.id, template_id: autoMode ? null : templateId, doctor_ids: doctorIds, regulator: regCode, auto_template: autoMode,
      });
      setBusy("Preparing messages for review…");
      if (autoMode && tab === "EMAIL" && (!auto?.html || emailLoading)) throw new Error("The email is still being prepared. Try again in a moment.");
      const manual = autoMode && auto ? (tab === "EMAIL" ? { subject: subjEdit ?? auto.subject, body: auto.html } : { body: waEdit ?? auto.wa }) : undefined;
      await generateAll(res.campaign.id, (made, pending) => setBusy(`Preparing messages… ${made}/${pending}`), manual);
      if (audience === "SCHEDULED") {
        await api.post("/scheduler/reminders/link-campaign", { reminder_ids: recipients.map((r) => r.id), campaign_id: res.campaign.id });
      }
      qc.invalidateQueries({ queryKey: ["sched-reminders"] });
      toast.info(`${res.counts.pending} message(s) ready for review${res.counts.skipped ? `; ${res.counts.skipped} skipped (reasons in review)` : ""}. Nothing has been sent yet.`);
      setConfirm(false); setCampaignId(res.campaign.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create the campaign");
    } finally {
      setBusy(null);
    }
  };

  if (campaignId) {
    return (
      <RegulatorProvider code={regCode}>
        <div className="space-y-4">
          <Button variant="outline" size="sm" onClick={() => setCampaignId(null)}><ArrowLeft className="h-3.5 w-3.5" /> Back to Drug Intelligence</Button>
          <CampaignReview id={campaignId} />
        </div>
      </RegulatorProvider>
    );
  }

  return (
    <div>
      <PageHeader
        title="Drug Intelligence"
        description="FDA · EMA · PMDA approvals · Paste a link · Enter a drug name · Preview the message and send to scheduled doctors after approval"
        actions={<>
          <Button variant="outline" onClick={latest}><Sparkles className="h-4 w-4 text-[#e2c97e]" /> Latest Approvals</Button>
          <Button className="!bg-[#00c896] hover:!bg-[#00b386]" disabled={!drug || !ready || !doctorIds.length} onClick={() => setConfirm(true)}>
            <Send className="h-4 w-4" /> {audience === "SCHEDULED" ? "Send to Scheduled" : `Send to all ${audienceLabel}`}
          </Button>
        </>}
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          <Card className="p-4">
            <div className="grid grid-cols-3 gap-2">
              {([["auto", "Auto Search", Search], ["url", "Paste URL", Link2], ["name", "Drug Name", PenLine]] as const).map(([k, l, Icon]) => (
                <button key={k} type="button" onClick={() => setMode(k)}
                  className={cn("flex items-center justify-center gap-2 rounded-lg border py-2.5 text-[12.5px] font-semibold transition-colors",
                    mode === k ? "border-[#0099e6] bg-[rgba(0,118,198,0.15)] text-[#3db5f2]" : "border-line text-ink-soft hover:text-ink")}>
                  <Icon className="h-3.5 w-3.5" /> {l}
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] text-ink-soft">Source:</span>
              {(["ALL", ...REGS] as Reg[]).map((r) => <Chip key={r} on={reg === r} onClick={() => setReg(r)} className="h-6 px-2.5 text-[10.5px]">{r === "ALL" ? "All" : r}</Chip>)}
            </div>
            <form className="mt-3" onSubmit={(e) => { e.preventDefault(); (mode === "auto" ? autoSearch : mode === "url" ? fromUrl : byName)(); }}>
              {mode === "auto" && (
                <div className="flex gap-2">
                  <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Osimertinib, Pembrolizumab, Zanubrutinib…" />
                  <Button type="submit" disabled={!q.trim() || loading}>Search</Button>
                </div>
              )}
              {mode === "url" && (
                <div>
                  <div className="flex gap-2">
                    <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste an FDA.gov, ema.europa.eu, PMDA or DailyMed link…" />
                    <Button type="submit" disabled={!url.trim() || loading}>Fetch</Button>
                  </div>
                  <p className="mt-1.5 text-[11px] text-ink-soft">The link is matched to the drug records already in your FDA / EMA / PMDA data (application number or drug name in the link).</p>
                </div>
              )}
              {mode === "name" && (
                <div className="grid gap-2 md:grid-cols-[1.3fr_1fr_1fr_auto]">
                  <Input value={nm.name} onChange={(e) => setNm({ ...nm, name: e.target.value })} placeholder="Drug name (generic)" />
                  <Input value={nm.brand} onChange={(e) => setNm({ ...nm, brand: e.target.value })} placeholder="Brand (optional)" />
                  <Input value={nm.spec} onChange={(e) => setNm({ ...nm, spec: e.target.value })} placeholder="Specialty (optional)" />
                  <Button type="submit" disabled={!nm.name.trim() || loading}>Find</Button>
                </div>
              )}
            </form>
          </Card>

          <Card className="flex min-h-[430px] flex-col">
            {loading ? (
              <div className="space-y-3 p-5"><Skeleton className="h-6 w-1/3" /><Skeleton className="h-10 w-2/3" /><Skeleton className="h-28" /><Skeleton className="h-20" /></div>
            ) : !drug ? (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                <Pill className="mb-3 h-12 w-12 -rotate-45 text-[#c9a84c] opacity-60" />
                <div className="font-display text-[22px] text-ink-muted">Drug Update Center</div>
                <p className="mt-2 text-[12px] leading-relaxed text-ink-soft">
                  {note ?? <>Click <button type="button" onClick={latest} className="font-semibold text-[#3db5f2] hover:underline">Latest Approvals</button> · Search a drug name<br />Paste a URL · or enter the drug name</>}
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between border-b border-line px-5 py-2.5 text-[11px] text-ink-soft">
                  <span>{heading}</span><span>{idx + 1} / {groups.length}</span>
                </div>
                <DrugSlide d={drug} g={group!} />
                <div className="mt-auto flex items-center justify-between border-t border-line px-5 py-3">
                  <Button variant="outline" size="sm" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>← Prev</Button>
                  <div className="flex gap-1.5">
                    {groups.map((_, i) => (
                      <button key={i} type="button" onClick={() => setIdx(i)} aria-label={`Drug ${i + 1}`}
                        className={cn("h-1.5 rounded-full transition-all", i === idx ? "w-5 bg-[#0099e6]" : "w-1.5 bg-[#253a60] hover:bg-[#3a5585]")} />
                    ))}
                  </div>
                  <Button variant="outline" size="sm" disabled={idx >= groups.length - 1} onClick={() => setIdx(idx + 1)}>Next →</Button>
                </div>
              </>
            )}
          </Card>
        </div>

        <RegulatorProvider code={regCode}>
          <Card className="space-y-3 p-4 xl:sticky xl:top-[72px] xl:self-start">
            <div className="section-label">Message preview</div>
            <div className="grid grid-cols-2 gap-2">
              {([["WHATSAPP", "WhatsApp", MessageCircle, "#3ddcb1", "rgba(0,200,150"], ["EMAIL", "Email", Mail, "#3db5f2", "rgba(0,153,230"]] as const).map(([k, l, Icon, c, rgb]) => (
                <button key={k} type="button" onClick={() => setTab(k)}
                  className={cn("flex items-center justify-center gap-1.5 rounded-lg border py-2 text-[12px] font-semibold transition-colors", tab === k ? "" : "border-line text-ink-soft hover:text-ink")}
                  style={tab === k ? { color: c, borderColor: c, background: `${rgb},0.12)` } : undefined}>
                  <Icon className="h-3.5 w-3.5" /> {l}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-line p-1">
              {([["AUTO", "✨ Auto template"], ["SAVED", "Saved template"]] as const).map(([k, l]) => (
                <button key={k} type="button" onClick={() => setTplMode(k)}
                  className={cn("rounded-md py-1.5 text-[11.5px] font-semibold", tplMode === k ? "bg-[rgba(0,118,198,0.2)] text-[#3db5f2]" : "text-ink-soft hover:text-ink")}>{l}</button>
              ))}
            </div>
            {autoMode ? (
              <AutoPreview channel={tab} auto={auto} name={group ? displayName(group) : ""}
                waEdit={waEdit} setWaEdit={setWaEdit} subjEdit={subjEdit} setSubjEdit={setSubjEdit}
                disclaimer={disclaimer} setDisclaimer={setDisclaimer} guideline={guideline} setGuideline={setGuideline} ids={emailIds.slice(0, 5)} />
            ) : (<>
              <TemplateSelect channel={tab} value={templateId} onChange={(id) => setTemplates((t) => ({ ...t, [tplKey]: id }))} />
              <Preview drug={drug} channel={tab} templateId={templateId} />
            </>)}

            <div className="grid grid-cols-2 gap-2">
              <a href={group ? readUrl(group) ?? undefined : undefined} target="_blank" rel="noreferrer"
                className={cn("flex flex-col items-center rounded-lg border border-[rgba(0,153,230,0.35)] bg-[rgba(0,153,230,0.08)] py-2 text-[11.5px] font-bold text-[#3db5f2]",
                  !(group && readUrl(group)) && "pointer-events-none opacity-40")}>
                <span className="flex items-center gap-1.5"><BookOpen className="h-3.5 w-3.5" /> READ</span>
                <span className="text-[10px] font-normal">Full official record</span>
              </a>
              <div className="flex flex-col items-center rounded-lg border border-[rgba(0,200,150,0.35)] bg-[rgba(0,200,150,0.08)] py-2 text-[11.5px] font-bold text-[#3ddcb1]">
                <span className="flex items-center gap-1.5"><Headphones className="h-3.5 w-3.5" /> LISTEN</span>
                <span className="text-[10px] font-normal">Audio summary</span>
              </div>
            </div>
            {drug && auto ? <ListenBar key={drug.id + auto.listen.length} text={auto.listen} title={`Audio summary for ${group ? displayName(group) : title(drug)}`} />
              : <p className="rounded-lg border border-line bg-cream px-3 py-2.5 text-[11px] text-ink-soft">Audio is ready when a drug is selected.</p>}

            <div>
              <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-ink-soft">Send to</div>
              <div className="flex flex-wrap gap-1.5">
                {([["SCHEDULED", "Scheduled"], ["ONCOLOGY", "All Oncology"], ["HEMATOLOGY", "All Hematology"], ["RARE_DISEASE", "All Rare Disease"]] as const).map(([k, l]) => (
                  <Chip key={k} on={audience === k} onClick={() => setAudience(k)} className="h-6 px-2.5 text-[10.5px]">{l}</Chip>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between text-[11px] text-ink-soft">
              {audience === "SCHEDULED" ? (<>
                <span>{reminders.isLoading ? "Loading scheduled doctors…" : `${doctorIds.length} scheduled doctor(s) for ${tab === "WHATSAPP" ? "WhatsApp" : "Email"}`}</span>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} /> Due now only</label>
              </>) : (
                <span>{aud.isLoading ? `Finding ${audienceLabel} doctors…` : aud.data
                  ? `${aud.data.ready} ${audienceLabel} doctor(s) ready on ${tab === "WHATSAPP" ? "WhatsApp" : "Email"}` +
                    (aud.data.no_contact ? ` · ${aud.data.no_contact} without ${tab === "WHATSAPP" ? "WhatsApp number" : "valid email"}` : "") +
                    (aud.data.not_eligible ? ` · ${aud.data.not_eligible} contacted too recently` : "")
                  : ""}</span>
              )}
            </div>
            <Button className="w-full !bg-[#00c896] hover:!bg-[#00b386]" disabled={!drug || !ready || !doctorIds.length} onClick={() => setConfirm(true)}>
              <Send className="h-4 w-4" /> Send to {doctorIds.length} Doctors
            </Button>
            {!ready && drug && <p className="text-[10.5px] text-ink-soft">Pick a template to send.</p>}
          </Card>
        </RegulatorProvider>
      </div>

      <Dialog open={confirm} onOpenChange={(o) => !busy && setConfirm(o)} title="Prepare messages for review"
        description={drug ? `${title(drug)} · ${regCode} · ${tab === "WHATSAPP" ? "WhatsApp" : "Email"} · ${doctorIds.length} ${audienceLabel} doctor(s)` : ""}
        footer={<>
          <Button variant="outline" disabled={!!busy} onClick={() => setConfirm(false)}>Cancel</Button>
          <Button disabled={!!busy || !ready} onClick={send}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> {busy}</> : <>Create & review</>}</Button>
        </>}>
        <p className="text-[12.5px] leading-relaxed text-ink-muted">
          This creates one message per doctor from the {autoMode ? "auto template shown in the preview" : "selected template"} and opens the review screen. <b className="text-ink">Nothing is sent until you approve and press Send there.</b> {audience === "SCHEDULED" ? "The scheduled reminders move to “In campaign”." : "Doctors whose specialty does not match this drug, or who were contacted too recently, are skipped and listed in the review."}
        </p>
        {!ready && <p className="mt-2 text-[12px] text-[#f8c063]">Choose a template in the message preview first.</p>}
      </Dialog>
    </div>
  );
}

function Field({ label, value, wide, highlight }: { label: string; value: React.ReactNode; wide?: boolean; highlight?: boolean }) {
  return (
    <div className={cn("rounded-lg border px-3.5 py-3", wide && "md:col-span-2",
      highlight ? "border-[rgba(0,153,230,0.4)] bg-[rgba(0,118,198,0.08)]" : "border-line bg-cream")}>
      <div className={cn("mb-1 text-[10px] font-semibold uppercase tracking-[0.08em]", highlight ? "text-[#3db5f2]" : "text-ink-soft")}>{highlight && <Star className="mr-1 inline h-3 w-3 fill-[#e2c97e] text-[#e2c97e]" />}{label}</div>
      <div className="text-[12.5px] leading-relaxed text-ink">{value || <span className="text-ink-soft">Not stated in the source record</span>}</div>
    </div>
  );
}

function DrugSlide({ d, g }: { d: FdaDrug; g: DrugGroup }) {
  const ind = g.records.map((r) => r.indication).find(Boolean) ?? null;
  const facts = [
    ...g.records.map((r) => r.approval_date && `${r.regulator ?? "FDA"} approval ${fdaDate(r.approval_date)}${r.marketing_status ? ` (${r.marketing_status})` : ""}`),
    g.records.some((r) => r.orphan) && "Orphan designation (stated by source)",
    d.india_status && `India: ${INDIA_LABEL[d.india_status] ?? d.india_status}`,
  ].filter(Boolean).join(" · ");
  return (
    <div className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap gap-1.5">
        {approvals(g).map((a) => (
          <Badge key={a.reg} tone={a.reg === "FDA" ? "brand" : a.reg === "EMA" ? "violet" : "sky"}>{a.reg}{a.year ? ` ${a.year}` : ""}</Badge>
        ))}
        {areaOf(d) && <Badge tone="green">🏥 {areaOf(d)}</Badge>}
        {g.records.some((r) => r.orphan) && <Badge tone="amber">Orphan</Badge>}
      </div>
      <div>
        <h2 className="font-display text-[30px] leading-tight text-ink">{title(d)}</h2>
        <p className="text-[12.5px] text-ink-soft">{d.brand_name && <b className="text-ink-muted">{d.brand_name}</b>}{d.brand_name && d.manufacturer ? " · " : ""}{d.manufacturer}</p>
      </div>
      <div className="grid gap-2.5 md:grid-cols-2">
        <Field label="Indication" value={ind} />
        <Field label="Dosage" value={dosage(d)} />
        <Field label="Mechanism" value={mechanism(d) ?? g.records.map(mechanism).find(Boolean) ?? null} wide />
        <Field label="Approvals & key facts" value={facts} wide highlight />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {g.records.map((r) => sourceUrl(r) && (
          <a key={r.id} href={sourceUrl(r)!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-[11px] text-ink-soft hover:text-ink">
            <ExternalLink className="h-3 w-3" /> {r.regulator ?? "FDA"}: <span className="text-[#3db5f2]">{new URL(sourceUrl(r)!).hostname.replace(/^www\./, "")}</span>
          </a>
        ))}
      </div>
    </div>
  );
}

function AutoPreview({ channel, auto, name, waEdit, setWaEdit, subjEdit, setSubjEdit, disclaimer, setDisclaimer, guideline, setGuideline, ids }: {
  channel: MsgTab; auto: { subject: string; html: string; wa: string; listen: string } | null; name: string;
  waEdit: string | null; setWaEdit: (v: string | null) => void; subjEdit: string | null; setSubjEdit: (v: string | null) => void;
  disclaimer: string; setDisclaimer: (v: string) => void; guideline: string; setGuideline: (v: string) => void; ids: string[];
}) {
  if (!auto) return <div className="rounded-lg border border-line bg-cream px-3.5 py-3 text-[12px] italic text-ink-soft">Select a drug — the message is filled automatically in the KOL brief format.</div>;
  // Preview only: show where each doctor's name and hospital go.
  const shown = auto.html
    .replace(/\{\{doctor_name\}\}/g, "Dr. [Doctor name]")
    .replace(/\{\{#hospital_name\}\}([\s\S]*?)\{\{\/hospital_name\}\}/g, (_m, inner: string) => inner.replace(/\{\{hospital_name\}\}/g, "[Hospital]"));
  const doc = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#1d2433;margin:0"><div style="background:#172A5C;color:#fff;padding:10px 14px;font-weight:bold;font-size:14px">Ikris Pharma Network</div><div style="padding:14px">${shown || "<p style='color:#888'>Preparing the email…</p>"}</div></body></html>`;
  return (
    <div className="space-y-2">
      <p className="text-[10.5px] text-ink-soft">{channel === "EMAIL"
        ? <>Filled from the FDA / EMA / PMDA record of <b className="text-ink-muted">{name}</b> in the regulatory-update format. Each doctor gets their own name (Dr. is added once) and hospital. Empty data is left out.</>
        : <>Filled from the FDA / EMA / PMDA record of <b className="text-ink-muted">{name}</b> in the brief format (Drug name · Approvals · Indications · Dosage · class). Empty data is left out.</>}</p>
      {channel === "EMAIL" ? (<>
        <Input value={subjEdit ?? auto.subject} onChange={(e) => setSubjEdit(e.target.value)} placeholder="Subject" />
        <iframe title="Email preview" sandbox="" srcDoc={doc} className="h-[300px] w-full rounded-lg border border-line bg-white" />
        <TestSend ids={ids} subject={subjEdit ?? auto.subject} guideline={guideline} disclaimer={disclaimer} />
      </>) : (
        <>
          <Textarea value={waEdit ?? auto.wa} onChange={(e) => setWaEdit(e.target.value)} rows={11} voice={false} className="text-[12px] leading-relaxed" />
          {waEdit !== null && <button type="button" onClick={() => setWaEdit(null)} className="text-[10.5px] text-[#3db5f2] hover:underline">Reset to the auto text</button>}
        </>
      )}
      <Textarea value={guideline} onChange={(e) => setGuideline(e.target.value)} rows={2} placeholder="Optional guideline note (e.g. NCCN recommendation) — typed by you, added as its own section" className="text-[11.5px]" />
      <Textarea value={disclaimer} onChange={(e) => setDisclaimer(e.target.value)} rows={2} placeholder="Disclaimer (your approved wording)" className="text-[11.5px]" />
    </div>
  );
}

function Preview({ drug, channel, templateId }: { drug: FdaDrug | null; channel: MsgTab; templateId: string }) {
  const tpl = useQuery({
    queryKey: ["tpl-one", templateId],
    queryFn: () => api.get<{ subject: string | null; body: string }>(`/fda/templates/${templateId}`),
    enabled: !!templateId,
  });
  const pv = useQuery({
    queryKey: ["tpl-preview", templateId, drug?.id, channel],
    queryFn: () => api.post<{ subject: string | null; body: string; html?: string; missing: string[] }>("/fda/templates/preview", {
      subject: tpl.data?.subject ?? null, body: tpl.data!.body, channel, drug_id: drug!.id,
    }),
    enabled: !!drug && !!tpl.data?.body,
  });
  return (
    <div className="max-h-[330px] min-h-[200px] overflow-y-auto rounded-lg border border-line bg-cream px-3.5 py-3 text-[12px] leading-relaxed text-ink">
      {!drug ? <span className="italic text-ink-soft">Select a drug to preview…</span>
        : !templateId ? <span className="italic text-ink-soft">Choose a template above to see the exact message for {title(drug)}.</span>
        : pv.isLoading || tpl.isLoading ? <Skeleton className="h-24" />
        : pv.error ? <span className="text-[#f07f7f]">{pv.error instanceof Error ? pv.error.message : "Preview failed"}</span>
        : pv.data ? (
          <>
            {pv.data.subject && <p className="mb-2 font-semibold">Subject: {pv.data.subject}</p>}
            {channel === "EMAIL" && pv.data.html
              ? <iframe title="Email preview" sandbox="" srcDoc={pv.data.html} className="h-[300px] w-full rounded-md bg-white" />
              : <p className="whitespace-pre-wrap">{pv.data.body}</p>}
            {pv.data.missing.length > 0 && (
              <p className="mt-2 text-[10.5px] text-ink-soft">Filled per doctor when sending: {pv.data.missing.join(", ")}</p>
            )}
          </>
        ) : null}
    </div>
  );
}


/** Admin only (checked on the server): sends this email once to one address, with a sample doctor and hospital. */
function TestSend({ ids, subject, guideline, disclaimer }: { ids: string[]; subject: string; guideline: string; disclaimer: string }) {
  const [to, setTo] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  async function send() {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to.trim())) { toast.error("Enter a valid email address"); return; }
    setBusy(true);
    try {
      const res = await api.post<{ ok: boolean; to: string; error?: string | null }>("/fda/drug-email/test", {
        drug_ids: ids, to: to.trim(), subject: subject || null, guideline: guideline || null, disclaimer: disclaimer || null,
      });
      if (res.ok) toast.success(`Test email sent to ${res.to} (sample doctor: Dr. Test Doctor)`);
      else toast.error(res.error || "Test email failed");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Test email failed");
    } finally { setBusy(false); }
  }
  return (
    <div className="flex items-center gap-2">
      <Input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Send a test to (your email)" className="h-8 text-[12px]" />
      <Button type="button" size="sm" variant="outline" disabled={busy || !ids.length} onClick={send}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send test
      </Button>
    </div>
  );
}

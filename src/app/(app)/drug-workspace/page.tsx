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
function summary(d: FdaDrug) {
  const reg = d.regulator ?? "FDA";
  return [
    `${title(d)}${d.brand_name ? `, brand name ${d.brand_name}` : ""}${d.manufacturer ? `, from ${d.manufacturer}` : ""}.`,
    d.approval_date ? `${reg} approval on ${fdaDate(d.approval_date)}.` : "",
    d.indication ? `Indication: ${d.indication}` : "",
    dosage(d) ? `Dosage: ${dosage(d)}.` : "",
    mechanism(d) ? `Mechanism: ${mechanism(d)}.` : "",
  ].filter(Boolean).join(" ");
}

export default function DrugWorkspacePage() {
  const qc = useQueryClient();
  const [mode, setMode] = React.useState<Mode>("auto");
  const [reg, setReg] = React.useState<Reg>("ALL");
  const [q, setQ] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [nm, setNm] = React.useState({ name: "", brand: "", spec: "" });
  const [drugs, setDrugs] = React.useState<FdaDrug[]>([]);
  const [idx, setIdx] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [heading, setHeading] = React.useState("");
  const [tab, setTab] = React.useState<MsgTab>("WHATSAPP");
  const [templates, setTemplates] = React.useState<Record<string, string>>({});
  const [dueOnly, setDueOnly] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [campaignId, setCampaignId] = React.useState<string | null>(null);

  const drug = drugs[idx] ?? null;
  const regCode = (drug?.regulator ?? "FDA") as RegulatorCode;
  const tplKey = `${regCode}:${tab}`;
  const templateId = templates[tplKey] ?? "";

  const reminders = useQuery({ queryKey: ["sched-reminders"], queryFn: () => api.get<RemindersResponse>("/scheduler/reminders") });
  const recipients = React.useMemo(() => {
    const r = reminders.data;
    if (!r) return [];
    return r.items.filter((x) => x.status === "PENDING" && x.channels.includes(tab) && (!dueOnly || x.due_date <= r.today));
  }, [reminders.data, tab, dueOnly]);
  const doctorIds = [...new Set(recipients.map((r) => r.doctor_id))];

  const run = async (fn: () => Promise<FdaDrug[]>, label: string, emptyNote: string) => {
    setLoading(true); setNote(null); setHeading(label);
    try {
      const items = await fn();
      setDrugs(items); setIdx(0);
      if (!items.length) setNote(emptyNote);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Search failed");
    } finally {
      setLoading(false);
    }
  };

  const latest = () => run(() => searchDrugs("", reg), `Latest ${reg === "ALL" ? "FDA · EMA · PMDA" : reg} approvals`, "No approvals in your data yet.");
  const auto = () => q.trim() && run(() => searchDrugs(q.trim(), reg), `Results for “${q.trim()}”`, `“${q.trim()}” is not in your ${reg === "ALL" ? "FDA / EMA / PMDA" : reg} data.`);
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
    if (!drug || !templateId || !doctorIds.length) return;
    setBusy("Creating the campaign…");
    try {
      const res = await api.post<{ campaign: { id: string }; counts: { pending: number; skipped: number } }>("/campaigns", {
        name: `Scheduled: ${title(drug)} (${regCode} ${tab === "WHATSAPP" ? "WhatsApp" : "Email"})`.slice(0, 200),
        mode: "BULK", objective: null, channel: tab, message_method: "TEMPLATE", drug_mode: "MANUAL",
        drug_id: drug.id, template_id: templateId, doctor_ids: doctorIds, regulator: regCode,
      });
      setBusy("Preparing messages for review…");
      await generateAll(res.campaign.id, (made, pending) => setBusy(`Preparing messages… ${made}/${pending}`));
      await api.post("/scheduler/reminders/link-campaign", { reminder_ids: recipients.map((r) => r.id), campaign_id: res.campaign.id });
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
          <Button className="!bg-[#00c896] hover:!bg-[#00b386]" disabled={!drug || !doctorIds.length} onClick={() => setConfirm(true)}>
            <Send className="h-4 w-4" /> Send to Scheduled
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
            <form className="mt-3" onSubmit={(e) => { e.preventDefault(); (mode === "auto" ? auto : mode === "url" ? fromUrl : byName)(); }}>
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
                  <span>{heading}</span><span>{idx + 1} / {drugs.length}</span>
                </div>
                <DrugSlide d={drug} />
                <div className="mt-auto flex items-center justify-between border-t border-line px-5 py-3">
                  <Button variant="outline" size="sm" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>← Prev</Button>
                  <div className="flex gap-1.5">
                    {drugs.map((_, i) => (
                      <button key={i} type="button" onClick={() => setIdx(i)} aria-label={`Drug ${i + 1}`}
                        className={cn("h-1.5 rounded-full transition-all", i === idx ? "w-5 bg-[#0099e6]" : "w-1.5 bg-[#253a60] hover:bg-[#3a5585]")} />
                    ))}
                  </div>
                  <Button variant="outline" size="sm" disabled={idx >= drugs.length - 1} onClick={() => setIdx(idx + 1)}>Next →</Button>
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
            <TemplateSelect channel={tab} value={templateId} onChange={(id) => setTemplates((t) => ({ ...t, [tplKey]: id }))} />
            <Preview drug={drug} channel={tab} templateId={templateId} />

            <div className="grid grid-cols-2 gap-2">
              <a href={drug ? sourceUrl(drug) ?? undefined : undefined} target="_blank" rel="noreferrer"
                className={cn("flex flex-col items-center rounded-lg border border-[rgba(0,153,230,0.35)] bg-[rgba(0,153,230,0.08)] py-2 text-[11.5px] font-bold text-[#3db5f2]",
                  !(drug && sourceUrl(drug)) && "pointer-events-none opacity-40")}>
                <span className="flex items-center gap-1.5"><BookOpen className="h-3.5 w-3.5" /> READ</span>
                <span className="text-[10px] font-normal">Full official record</span>
              </a>
              <div className="flex flex-col items-center rounded-lg border border-[rgba(0,200,150,0.35)] bg-[rgba(0,200,150,0.08)] py-2 text-[11.5px] font-bold text-[#3ddcb1]">
                <span className="flex items-center gap-1.5"><Headphones className="h-3.5 w-3.5" /> LISTEN</span>
                <span className="text-[10px] font-normal">Audio summary</span>
              </div>
            </div>
            {drug ? <ListenBar key={drug.id} text={summary(drug)} title={`Audio summary for ${title(drug)}`} />
              : <p className="rounded-lg border border-line bg-cream px-3 py-2.5 text-[11px] text-ink-soft">Audio is ready when a drug is selected.</p>}

            <div className="flex items-center justify-between text-[11px] text-ink-soft">
              <span>{reminders.isLoading ? "Loading scheduled doctors…" : `${doctorIds.length} scheduled doctor(s) for ${tab === "WHATSAPP" ? "WhatsApp" : "Email"}`}</span>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} /> Due now only</label>
            </div>
            <Button className="w-full !bg-[#00c896] hover:!bg-[#00b386]" disabled={!drug || !templateId || !doctorIds.length} onClick={() => setConfirm(true)}>
              <Send className="h-4 w-4" /> Send to {doctorIds.length} Doctors
            </Button>
            {!templateId && drug && <p className="text-[10.5px] text-ink-soft">Pick a template to send.</p>}
          </Card>
        </RegulatorProvider>
      </div>

      <Dialog open={confirm} onOpenChange={(o) => !busy && setConfirm(o)} title="Prepare messages for review"
        description={drug ? `${title(drug)} · ${regCode} · ${tab === "WHATSAPP" ? "WhatsApp" : "Email"} · ${doctorIds.length} scheduled doctor(s)` : ""}
        footer={<>
          <Button variant="outline" disabled={!!busy} onClick={() => setConfirm(false)}>Cancel</Button>
          <Button disabled={!!busy || !templateId} onClick={send}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> {busy}</> : <>Create & review</>}</Button>
        </>}>
        <p className="text-[12.5px] leading-relaxed text-ink-muted">
          This creates one message per doctor from the selected template and opens the review screen. <b className="text-ink">Nothing is sent until you approve and press Send there.</b> The scheduled reminders move to “In campaign”.
        </p>
        {!templateId && <p className="mt-2 text-[12px] text-[#f8c063]">Choose a template in the message preview first.</p>}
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

function DrugSlide({ d }: { d: FdaDrug }) {
  const reg = d.regulator ?? "FDA";
  const year = d.approval_date?.slice(0, 4);
  const facts = [
    d.approval_date && `${reg} approval ${fdaDate(d.approval_date)}`,
    d.marketing_status,
    d.orphan && "Orphan designation (stated by source)",
    d.india_status && `India: ${INDIA_LABEL[d.india_status] ?? d.india_status}`,
  ].filter(Boolean).join(" · ");
  const src = sourceUrl(d);
  return (
    <div className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap gap-1.5">
        <Badge tone={reg === "FDA" ? "brand" : reg === "EMA" ? "violet" : "sky"}>{reg}{year ? ` ${year}` : ""}</Badge>
        {areaOf(d) && <Badge tone="green">🏥 {areaOf(d)}</Badge>}
        {d.orphan && <Badge tone="amber">Orphan</Badge>}
      </div>
      <div>
        <h2 className="font-display text-[30px] leading-tight text-ink">{title(d)}</h2>
        <p className="text-[12.5px] text-ink-soft">{d.brand_name && <b className="text-ink-muted">{d.brand_name}</b>}{d.brand_name && d.manufacturer ? " · " : ""}{d.manufacturer}</p>
      </div>
      <div className="grid gap-2.5 md:grid-cols-2">
        <Field label="Indication" value={d.indication} />
        <Field label="Dosage" value={dosage(d)} />
        <Field label="Mechanism" value={mechanism(d)} wide />
        <Field label="Key facts" value={facts} wide highlight />
      </div>
      {src && (
        <a href={src} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-[11px] text-ink-soft hover:text-ink">
          <ExternalLink className="h-3 w-3" /> Source: <span className="text-[#3db5f2]">{new URL(src).hostname.replace(/^www\./, "")}</span>
        </a>
      )}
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

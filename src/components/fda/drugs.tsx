"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, Loader2, RefreshCw, Search, ShieldCheck, Sparkles } from "lucide-react";
import { MoleculeList, type NewMolecule } from "@/components/reminders-shared";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-provider";
import { Badge, statusTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Dialog, EmptyState, ErrorState, Pagination, Skeleton, StatCard, Td, Th } from "@/components/ui/misc";
import { ListenBar } from "@/components/voice";
import { api } from "@/lib/api";
import { AREA_LABEL, AREA_TONE, fdaDate, INDIA_LABEL, INDIA_TONE, type Classification, type FdaDrug, type FdaOverview, type OtherApproval, type SyncRun } from "@/lib/fda";
import { formatDateTime, number } from "@/lib/utils";
import { REGULATORS, useRegulator, type RegulatorCode } from "@/lib/regulator";
import { RegSyncCard } from "@/components/fda/reg-sync";

export function AreaBadge({ value }: { value?: string | null }) {
  const v = value || "NEEDS_REVIEW";
  return <Badge tone={AREA_TONE[v] ?? "neutral"}>{AREA_LABEL[v] ?? v}</Badge>;
}

export function IndiaBadge({ value }: { value?: string | null }) {
  const v = value || "NOT_CHECKED";
  return <Badge tone={INDIA_TONE[v] ?? "neutral"}>{INDIA_LABEL[v] ?? v}</Badge>;
}

const REG_TONE: Record<string, "brand" | "violet" | "red"> = { FDA: "brand", EMA: "violet", PMDA: "red" };
const REG_FULL: Record<string, string> = { FDA: "USFDA", EMA: "EMA (Europe)", PMDA: "PMDA (Japan)" };

/** "Also approved: EMA 2015 · PMDA 2016" — the same molecule approved by the other regulators. */
export function AlsoApproved({ items, className }: { items?: OtherApproval[] | null; className?: string }) {
  if (!items?.length) return null;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className ?? ""}`}>
      <span className="text-[10.5px] font-medium text-ink-soft">Also approved:</span>
      {items.map((o) => (
        <Badge key={o.regulator} tone={REG_TONE[o.regulator] ?? "neutral"}
          title={`${REG_FULL[o.regulator] ?? o.regulator}: ${o.drug_name}${o.approval_date ? `, ${fdaDate(o.approval_date)}` : ""}`}>
          {o.regulator}{o.approval_date ? ` ${o.approval_date.slice(0, 4)}` : ""}
        </Badge>
      ))}
    </span>
  );
}

export function DrugIntelligence() {
  const { me } = useAuth();
  const R = useRegulator();
  const [orphan, setOrphan] = React.useState(false);
  const qc = useQueryClient();
  const [q, setQ] = React.useState("");
  const [debounced, setDebounced] = React.useState("");
  const [dept, setDept] = React.useState("");
  const [india, setIndia] = React.useState("not_approved");
  const [sort, setSort] = React.useState("newest");
  const [page, setPage] = React.useState(1);
  const [openId, setOpenId] = React.useState<string | null>(null);
  React.useEffect(() => {
    const t = setTimeout(() => { setDebounced(q); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const overview = useQuery({ queryKey: ["fda-overview", R.code], queryFn: () => api.get<FdaOverview>("/fda/overview", { regulator: R.code }) });
  const drugs = useQuery({
    queryKey: ["fda-drugs", R.code, debounced, dept, india, sort, orphan, page],
    queryFn: () => api.get<{ items: FdaDrug[]; total: number }>("/fda/drugs", { q: debounced, department: dept, india, sort, page, page_size: 25, regulator: R.code, orphan: orphan || undefined }),
  });

  const by = overview.data?.by_department ?? {};
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Not approved in India" value={overview.isLoading ? "…" : number(overview.data?.total)}
          hint={overview.data ? `of ${number(overview.data.total_all)} ${R.short} drugs` : undefined} />
        <StatCard label="Oncology" value={overview.isLoading ? "…" : number(by.ONCOLOGY)} tone="sky" />
        <StatCard label="Hematology" value={overview.isLoading ? "…" : number(by.HEMATOLOGY)} tone="red" />
        <StatCard label="Rare Disease" value={overview.isLoading ? "…" : number(by.RARE_DISEASE)} tone="violet" />
        <StatCard label="Other" value={overview.isLoading ? "…" : number(by.OTHER)} />
        <StatCard label="Needs review" value={overview.isLoading ? "…" : number(overview.data?.needs_review)} tone="amber"
          hint="Never offered for sending" />
      </div>

      <NewMoleculesCard />

      <CdscoCard overview={overview.data} isAdmin={me?.role === "ADMIN"} onDone={() => {
        qc.invalidateQueries({ queryKey: ["fda-overview"] });
        qc.invalidateQueries({ queryKey: ["fda-drugs"] });
      }} />

      {R.code === "FDA" ? (
        <SyncCard overview={overview.data} isAdmin={me?.role === "ADMIN"} onDone={() => {
          qc.invalidateQueries({ queryKey: ["fda-overview"] });
          qc.invalidateQueries({ queryKey: ["fda-drugs"] });
        }} />
      ) : (
        <RegSyncCard overview={overview.data} isAdmin={me?.role === "ADMIN"} onDone={() => {
          qc.invalidateQueries({ queryKey: ["fda-overview"] });
          qc.invalidateQueries({ queryKey: ["fda-drugs"] });
          qc.invalidateQueries({ queryKey: ["new-molecules"] });
        }} />
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search drug, ingredient, manufacturer, ${R.numberHint}…`} className="pl-8" />
          </div>
          <Select value={dept} onChange={(e) => { setDept(e.target.value); setPage(1); }} className="w-auto" aria-label="Department">
            <option value="">All areas</option>
            <option value="ONCOLOGY">Oncology</option>
            <option value="HEMATOLOGY">Hematology</option>
            <option value="RARE_DISEASE">Rare Disease</option>
            <option value="OTHER">Other</option>
            <option value="NEEDS_REVIEW">Needs review</option>
          </Select>
          <Select value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }} className="w-auto" aria-label="Sort">
            <option value="newest">Newest {R.short} approval first</option>
            <option value="latest_action">Latest {R.short} action first</option>
            <option value="name">Name A–Z</option>
          </Select>
          <Select value={india} onChange={(e) => { setIndia(e.target.value); setPage(1); }} className="w-auto" aria-label="India status">
            <option value="not_approved">Not approved in India</option>
            {me?.role === "ADMIN" && <>
              <option value="unknown">India status: check manually</option>
              <option value="approved">Approved in India</option>
              <option value="not_checked">Not checked yet</option>
              <option value="all">All {R.short} drugs</option>
            </>}
          </Select>
          {R.code !== "FDA" && (
            <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
              <input type="checkbox" checked={orphan} onChange={(e) => { setOrphan(e.target.checked); setPage(1); }} /> Orphan only
            </label>
          )}
          {me?.role === "ADMIN" && (overview.data?.needs_review ?? 0) > 0 && <AiReviewButton />}
        </div>
        {drugs.error ? <div className="p-4"><ErrorState error={drugs.error} onRetry={() => drugs.refetch()} /></div>
          : drugs.isLoading ? <div className="space-y-2 p-4"><Skeleton className="h-9" /><Skeleton className="h-9" /><Skeleton className="h-9" /></div>
          : !drugs.data?.items.length ? (
            <EmptyState icon={ShieldCheck} title={overview.data?.total ? "No drugs match" : `No ${R.short} data yet`}
              description={overview.data?.total ? "Try another search or area." : me?.role === "ADMIN"
                ? `Load ${R.short} data with the import card above.` : `An administrator needs to load the ${R.short} data first.`} />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr><Th>Drug</Th><Th>Active ingredient</Th><Th>Department</Th><Th>{R.statusLabel}</Th><Th>Approval date</Th><Th>India (CDSCO)</Th></tr></thead>
                  <tbody>
                    {drugs.data.items.map((d) => (
                      <tr key={d.id} onClick={() => setOpenId(d.id)} className="cursor-pointer hover:bg-slate-50/70">
                        <Td>
                          <p className="font-medium text-ink">
                            {isNew(d.approval_date) && <span className="mr-1.5 rounded bg-emerald-600 px-1.5 py-0.5 align-middle text-[10px] font-bold text-white">NEW</span>}
                            {d.drug_name}
                            {d.orphan && <span className="ml-1.5 rounded bg-violet-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-violet-800">Orphan</span>}
                          </p>
                          <p className="text-[11px] text-ink-soft">{d.application_number}{d.manufacturer ? ` · ${d.manufacturer}` : ""}</p>
                          {d.application_number?.startsWith("PMDA-JP-") && (
                            <Badge tone="amber" className="mt-1" title="From PMDA's Japanese approval list; name, ingredient and indication translated by AI. Check the PMDA source.">Translated from Japanese</Badge>
                          )}
                          <AlsoApproved items={d.also_approved} className="mt-1" />
                        </Td>
                        <Td className="max-w-[240px] text-ink-muted"><span className="line-clamp-2">{d.active_ingredient || d.generic_name || "—"}</span></Td>
                        <Td>
                          <div className="flex flex-wrap gap-1">
                            {d.classification_status === "NEEDS_REVIEW" ? <AreaBadge value="NEEDS_REVIEW" />
                              : (d.therapeutic_areas.length ? d.therapeutic_areas : [d.department]).map((a) => <AreaBadge key={a} value={a} />)}
                          </div>
                        </Td>
                        <Td>{d.fda_status ? <Badge tone="green">{d.fda_status}</Badge> : <span className="text-xs text-ink-soft">Not stated</span>}</Td>
                        <Td className="whitespace-nowrap tabular-nums">{fdaDate(d.approval_date)}</Td>
                        <Td><IndiaBadge value={d.india_status} /></Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} pageSize={25} total={drugs.data.total} onPage={setPage} />
            </>
          )}
      </Card>
      {openId && <DrugDetail id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function isNew(approval?: string | null, days = 90): boolean {
  if (!approval) return false;
  return Date.now() - new Date(`${approval}T00:00:00+05:30`).getTime() <= days * 86400000;
}

function NewMoleculesCard() {
  const R = useRegulator();
  const [days, setDays] = React.useState(180);
  const { data, isLoading } = useQuery({
    queryKey: ["new-molecules", R.code, days],
    queryFn: () => api.get<NewMolecule[]>("/fda/new-molecules", { days, regulator: R.code }),
  });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return (
    <Card className="border-emerald-200">
      <div className="flex flex-wrap items-center gap-2 border-b border-emerald-100 bg-emerald-50 px-5 py-2.5">
        <Sparkles className="h-4 w-4 text-emerald-700" />
        <p className="text-sm font-semibold text-emerald-900">New molecule alerts</p>
        <span className="text-xs text-emerald-800">First {R.short} approval of an active ingredient, not approved in India{R.code === "FDA" ? " · checked daily" : ""}</span>
        <Select value={days} onChange={(e) => setDays(Number(e.target.value))} className="ml-auto h-8 w-auto text-xs" aria-label="Period">
          <option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={180}>Last 6 months</option><option value={365}>Last 12 months</option>
        </Select>
      </div>
      {isLoading ? <div className="p-4"><Skeleton className="h-20" /></div> : !data?.length ? (
        <p className="px-5 py-4 text-sm text-ink-soft">No new molecules in this period.</p>
      ) : (
        <div className="max-h-80 overflow-y-auto"><MoleculeList items={data} today={today} regulator={R.short} /></div>
      )}
    </Card>
  );
}

function CdscoCard({ overview, isAdmin, onDone }: { overview?: FdaOverview; isAdmin: boolean; onDone: () => void }) {
  const [running, setRunning] = React.useState<string | null>(null);
  const india = overview?.india ?? {};
  const run = async () => {
    setRunning("Reading CDSCO lists…");
    try {
      for (let i = 0; i < 40; i++) {
        const r = await api.post<{ done: boolean; processed: number; remaining: number; documents_listed: number; result?: Record<string, number>; scanned_without_text?: string[]; errors?: string[] }>("/fda/cdsco/sync");
        if (!r.done) { setRunning(`Reading CDSCO lists… ${r.documents_listed - r.remaining} of ${r.documents_listed}`); continue; }
        const res = r.result ?? {};
        toast.success(`India check done: ${res.NOT_FOUND ?? 0} not approved in India, ${res.APPROVED ?? 0} approved, ${res.UNKNOWN ?? 0} to check manually.`,
          { description: r.scanned_without_text?.length ? `${r.scanned_without_text.length} CDSCO PDF(s) are scanned images without text and could not be read.` : undefined });
        break;
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "CDSCO check failed");
    } finally { setRunning(null); onDone(); }
  };
  return (
    <Card>
      <CardHeader title="India approval check (CDSCO)"
        description="Only drugs that do not appear in CDSCO's official lists of new drugs approved in India are shown and offered for messages."
        action={isAdmin && <Button size="sm" variant="outline" disabled={!!running} onClick={run}>{running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}{running ?? "Check CDSCO approvals"}</Button>} />
      <CardBody className="grid grid-cols-2 gap-4 text-sm md:grid-cols-5">
        <Info label="Not approved in India" value={number((india.NOT_FOUND ?? 0) + (india.MANUAL_NOT_APPROVED ?? 0))} />
        <Info label="Approved in India (hidden)" value={number((india.APPROVED ?? 0) + (india.MANUAL_APPROVED ?? 0))} />
        <Info label="Check manually (hidden)" value={number(india.UNKNOWN)} />
        <Info label="CDSCO lists read" value={number(overview?.cdsco_documents)} />
        <Info label="Last checked" value={overview?.cdsco_checked_at ? formatDateTime(overview.cdsco_checked_at) : "Never"} />
      </CardBody>
      <div className="border-t border-line px-5 py-2 text-[11px] text-ink-soft">
        Source: <a className="underline" href="https://cdsco.gov.in/opencms/opencms/en/Approval_new/Approved-New-Drugs/" target="_blank" rel="noreferrer">CDSCO — List of Approved New Drugs</a>. Absence from these lists is strong evidence, not legal proof; an admin can confirm or correct any drug.
      </div>
    </Card>
  );
}

function SyncCard({ overview, isAdmin, onDone }: { overview?: FdaOverview; isAdmin: boolean; onDone: () => void }) {
  const [running, setRunning] = React.useState(false);
  const [progress, setProgress] = React.useState<{ fetched: number; new: number; updated: number; unchanged: number; failed: number; stream: number; streams: number } | null>(null);
  const last = overview?.last_sync;

  const run = async (restart = false, mode: "AUTO" | "FULL" = "AUTO") => {
    setRunning(true);
    const acc = { fetched: 0, new: 0, updated: 0, unchanged: 0, failed: 0, stream: 0, streams: 0 };
    setProgress(acc);
    try {
      let first = true;
      for (let i = 0; i < 60; i++) {
        const r = await api.post<{ done: boolean; status: string; fetched: number; new: number; updated: number; unchanged: number; failed: number; stream: number; streams: number; errors: string[] }>(
          "/fda/sync", { mode, restart: first && restart });
        first = false;
        acc.fetched += r.fetched; acc.new += r.new; acc.updated += r.updated; acc.unchanged += r.unchanged; acc.failed += r.failed;
        acc.stream = r.stream; acc.streams = r.streams;
        setProgress({ ...acc });
        onDone();
        if (r.done) {
          if (r.status === "FAILED") toast.error("FDA synchronization failed. Please try again.", { description: r.errors?.[0] });
          else toast.success(`FDA sync finished: ${acc.new} new, ${acc.updated} updated, ${acc.unchanged} unchanged${acc.failed ? `, ${acc.failed} failed` : ""}.`);
          break;
        }
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "FDA synchronization failed. Please try again.");
    } finally {
      setRunning(false);
      onDone();
    }
  };

  const stale = last?.status === "RUNNING" && !running;
  return (
    <Card>
      <CardHeader title="FDA Drug Synchronization"
        description="Prescription NDA/BLA products whose FDA label indication covers oncology, hematology or rare disease. Runs daily and re-checks the last 120 days of FDA labels, because openFDA often adds a new label weeks after approval. Updates existing records; never duplicates."
        action={isAdmin && (
          <div className="flex shrink-0 gap-2 whitespace-nowrap">
            {stale && <Button variant="outline" size="sm" disabled={running} onClick={() => run(true)}>Restart</Button>}
            {!stale && (
              <Button variant="outline" size="sm" disabled={running} onClick={() => run(false, "FULL")}
                title="Re-reads every FDA label for oncology, hematology and rare disease, not only recent ones. Takes a few minutes.">
                Full re-check
              </Button>
            )}
            <Button size="sm" disabled={running} onClick={() => run(false)}
              title="Reads FDA labels from the last 120 days (openFDA often adds new labels weeks late).">
              {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              {running ? "Syncing…" : stale ? "Continue sync" : "Sync Now"}
            </Button>
          </div>
        )} />
      <CardBody className="grid grid-cols-2 gap-4 text-sm md:grid-cols-6">
        <Info label="Last sync" value={last ? formatDateTime(last.finished_at || last.started_at) : "Never"} />
        <Info label="Status" value={last ? <Badge tone={statusTone(last.status)}>{last.status === "RUNNING" ? (running ? "Running" : "Unfinished") : last.status}</Badge> : "—"} />
        <Info label="New drugs" value={number(running && progress ? progress.new : last?.new_count)} />
        <Info label="Updated" value={number(running && progress ? progress.updated : last?.updated_count)} />
        <Info label="Unchanged" value={number(running && progress ? progress.unchanged : last?.unchanged_count)} />
        <Info label="Failed" value={number(running && progress ? progress.failed : last?.failed_count)} />
      </CardBody>
      {running && progress && (
        <div className="border-t border-line px-5 py-2.5 text-xs text-ink-soft">
          <div className="mb-1.5 h-1.5 overflow-hidden rounded bg-slate-100">
            <div className="h-full bg-brand-700 transition-all" style={{ width: `${progress.streams ? Math.round((progress.stream / progress.streams) * 100) : 3}%` }} />
          </div>
          Read {number(progress.fetched)} FDA labels so far (search {Math.min(progress.stream + 1, progress.streams || 1)} of {progress.streams || "…"}). Keep this tab open; a first full sync takes a few minutes.
        </div>
      )}
      {!running && last?.errors?.length ? (
        <div className="border-t border-line px-5 py-2 text-xs text-red-700">Last error: {last.errors[last.errors.length - 1]}</div>
      ) : null}
      {overview?.last_sync?.source_last_updated && (
        <div className="border-t border-line px-5 py-2 text-[11px] text-ink-soft">openFDA data last updated by FDA on {fdaDate(overview.last_sync.source_last_updated)}.</div>
      )}
    </Card>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-ink-soft">{label}</p>
      <div className="mt-1 font-medium text-ink tabular-nums">{value}</div>
    </div>
  );
}

function AiReviewButton() {
  const qc = useQueryClient();
  const R = useRegulator();
  const m = useMutation({
    mutationFn: () => api.post<{ items: { status: string }[] }>(`/fda/drugs/classify-ai?limit=8&regulator=${R.code}`),
    onSuccess: (r) => {
      const ok = r.items.filter((i) => i.status === "AUTO").length;
      toast.success(`AI reviewed ${r.items.length}: ${ok} classified with a quote from the ${R.short} indication, ${r.items.length - ok} still need a person.`);
      qc.invalidateQueries({ queryKey: ["fda-overview"] });
      qc.invalidateQueries({ queryKey: ["fda-drugs"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "AI classification failed"),
  });
  return (
    <Button variant="outline" size="sm" disabled={m.isPending} onClick={() => m.mutate()}>
      {m.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} AI second opinion on review queue
    </Button>
  );
}

export function DrugDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { me } = useAuth();
  const R0 = useRegulator();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["fda-drug", id],
    queryFn: () => api.get<{ drug: FdaDrug; classifications: Classification[]; kegg: Record<string, string> | null; kegg_enabled: boolean }>(`/fda/drugs/${id}`),
  });
  const [review, setReview] = React.useState<{ department: string; areas: string[]; reason: string } | null>(null);
  const save = useMutation({
    mutationFn: (action: "APPROVED" | "REJECTED") => api.post(`/fda/drugs/${id}/classification`, {
      department: review!.department, therapeutic_areas: review!.areas.length ? review!.areas : [review!.department], action, reason: review!.reason,
    }),
    onSuccess: () => {
      toast.success("Classification saved");
      setReview(null);
      qc.invalidateQueries({ queryKey: ["fda-drug", id] });
      qc.invalidateQueries({ queryKey: ["fda-drugs"] });
      qc.invalidateQueries({ queryKey: ["fda-overview"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });
  const kegg = useMutation({
    mutationFn: () => api.post<{ found: boolean; conflict: string | null }>(`/fda/drugs/${id}/kegg`),
    onSuccess: (r) => {
      toast[r.found ? "success" : "info"](r.found ? (r.conflict ? "KEGG reference saved; it disagrees with the regulator data and is flagged for review." : "KEGG reference saved.") : "No KEGG entry found.");
      qc.invalidateQueries({ queryKey: ["fda-drug", id] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "KEGG lookup failed"),
  });

  const india = useMutation({
    mutationFn: (b: { status: string; reason: string }) => api.post(`/fda/drugs/${id}/india`, b),
    onSuccess: () => {
      toast.success("India status saved");
      qc.invalidateQueries({ queryKey: ["fda-drug", id] });
      qc.invalidateQueries({ queryKey: ["fda-drugs"] });
      qc.invalidateQueries({ queryKey: ["fda-overview"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });
  const d = data?.drug;
  const R = d?.regulator ? (REGULATORS[d.regulator as RegulatorCode] ?? R0) : R0;
  const current = data?.classifications?.[0];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title={d?.drug_name ?? `${R.short} drug`}
      description={d ? `${d.application_number} · ${d.fda_source}` : undefined}>
      {error ? <ErrorState error={error} /> : isLoading || !d ? <Skeleton className="h-64" /> : (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap gap-2">
            {d.drugs_at_fda_url && <a href={d.drugs_at_fda_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-slate-50">{R.recordLink} <ExternalLink className="h-3 w-3" /></a>}
            {d.label_url && d.label_url !== d.drugs_at_fda_url && <a href={d.label_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-slate-50">{R.labelLink} <ExternalLink className="h-3 w-3" /></a>}
            {d.fda_source_url && <a href={d.fda_source_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-slate-50">{R.sourceLink} <ExternalLink className="h-3 w-3" /></a>}
          </div>
          {d.review_flags?.length ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{d.review_flags.map((f) => <p key={f}>{f}</p>)}</div>
          ) : null}
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2">
            <Field label="Drug name" value={d.drug_name} />
            <Field label="Brand name" value={d.brand_name} />
            <Field label="Generic name" value={d.generic_name} />
            <Field label="Active ingredient" value={d.active_ingredient} />
            <Field label="Manufacturer / applicant" value={d.manufacturer} />
            <Field label="Application number" value={d.application_number} />
            <Field label="Dosage form" value={d.dosage_form} />
            <Field label="Strength" value={d.strength} />
            <Field label="Route" value={d.route} />
            <Field label="Therapeutic area" value={<div className="flex flex-wrap gap-1">{d.classification_status === "NEEDS_REVIEW" ? <AreaBadge value="NEEDS_REVIEW" /> : d.therapeutic_areas.map((a) => <AreaBadge key={a} value={a} />)}</div>} />
            <Field label={R.statusLabel} value={d.fda_status} />
            {d.orphan !== null && d.orphan !== undefined && <Field label="Orphan designation" value={d.orphan ? "Yes (stated by source)" : "No"} />}
            <Field label="Approval date" value={fdaDate(d.approval_date)} />
            <Field label={`Latest ${R.short} update`} value={fdaDate(d.latest_action_date)} />
            <Field label="Marketing status" value={d.marketing_status} />
            <Field label={R.code === "FDA" ? "Pharmacologic class" : R.code === "EMA" ? "Pharmacotherapeutic group / ATC" : "Review category"} value={d.pharm_class?.join("; ")} />
            <Field label="Label effective" value={fdaDate(d.label_effective_date)} />
            <Field label="Last updated" value={formatDateTime(d.last_synced_at)} />
            <Field label="Also approved by" value={d.also_approved?.length ? (
              <ul className="space-y-1">
                {d.also_approved.map((o) => (
                  <li key={o.regulator} className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={REG_TONE[o.regulator] ?? "neutral"}>{REG_FULL[o.regulator] ?? o.regulator}</Badge>
                    <span>{o.drug_name}{o.approval_date ? ` · ${fdaDate(o.approval_date)}` : ""}</span>
                  </li>
                ))}
              </ul>
            ) : `Not found in the other regulators' data`} />
            <Field label="India (CDSCO)" value={<IndiaBadge value={d.india_status} />} />
            <Field label="KEGG source" value={data?.kegg ? <a className="text-brand-700 underline" href={data.kegg.kegg_source_url} target="_blank" rel="noreferrer">{data.kegg.kegg_id}</a> : (data?.kegg_enabled ? "Not fetched" : "KEGG not enabled")} />
          </dl>
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-soft">Indication ({R.code === "FDA" ? "FDA label" : R.code === "EMA" ? "EMA therapeutic indication" : "PMDA approval note"})</p>
            {R.code !== "FDA" && <p className="mb-1 text-[11px] text-ink-soft">{R.sourceNote}</p>}
            <p className="max-h-48 overflow-y-auto whitespace-pre-line rounded-md bg-slate-50 p-3 text-[13px] leading-relaxed text-ink">{d.indication || "Not available"}</p>
            <ListenBar className="mt-2" title="drug summary"
              text={`${d.drug_name}${d.active_ingredient ? `, ${d.active_ingredient}` : ""}. ${R.approvalLabel}: ${d.fda_status ?? "status not stated"}${d.approval_date ? `, ${fdaDate(d.approval_date)}` : ""}. ${d.manufacturer ? `By ${d.manufacturer}. ` : ""}Indication: ${d.indication ?? "not available"}`} />
          </div>
          {d.india_evidence && <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-ink-muted"><b>India check:</b> {d.india_evidence}</p>}
          {data?.kegg?.conflict && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{data.kegg.conflict}</p>}
          {current && (
            <div className="rounded-md border border-line p-3 text-xs">
              <p className="font-medium text-ink">Classification: {AREA_LABEL[current.department] ?? current.department} · confidence {Math.round(current.confidence * 100)}% · {current.source === "FDA_LABEL_RULES" ? `${R.short} indication evidence` : current.source === "OPENROUTER" ? `AI (${current.model})` : "Manual review"}</p>
              <p className="mt-1 text-ink-muted">{current.reason}</p>
              {current.evidence?.length ? <p className="mt-1 text-ink-soft">Evidence: {current.evidence.slice(0, 8).map((e) => `“${e}”`).join(", ")}</p> : null}
            </div>
          )}
          {me?.role === "ADMIN" && (
            <div className="flex flex-wrap gap-2 border-t border-line pt-3">
              <Button size="sm" variant="outline" onClick={() => setReview({ department: d.department ?? "ONCOLOGY", areas: d.therapeutic_areas.filter((a) => a !== "OTHER"), reason: "" })}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Review classification
              </Button>
              {data?.kegg_enabled && <Button size="sm" variant="outline" disabled={kegg.isPending} onClick={() => kegg.mutate()}>Fetch KEGG reference</Button>}
              <Button size="sm" variant="outline" disabled={india.isPending} onClick={() => { const r = prompt("Reason (e.g. CDSCO approval letter / not marketed in India):"); if (r && r.length >= 3) india.mutate({ status: "MANUAL_NOT_APPROVED", reason: r }); }}>Mark not approved in India</Button>
              <Button size="sm" variant="outline" disabled={india.isPending} onClick={() => { const r = prompt("Reason (e.g. CDSCO approval year / reference):"); if (r && r.length >= 3) india.mutate({ status: "MANUAL_APPROVED", reason: r }); }}>Mark approved in India</Button>
              {d.india_status?.startsWith("MANUAL") && <Button size="sm" variant="ghost" disabled={india.isPending} onClick={() => india.mutate({ status: "AUTO", reason: "Back to automatic CDSCO check" })}>Use automatic check</Button>}
            </div>
          )}
          {review && (
            <div className="space-y-3 rounded-md border border-brand-200 bg-brand-50/40 p-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Primary department</Label>
                  <Select value={review.department} onChange={(e) => setReview({ ...review, department: e.target.value })}>
                    {["ONCOLOGY", "HEMATOLOGY", "RARE_DISEASE", "OTHER"].map((a) => <option key={a} value={a}>{AREA_LABEL[a]}</option>)}
                  </Select>
                </div>
                <div>
                  <Label>Also relevant to</Label>
                  <div className="flex flex-wrap gap-3 pt-2 text-xs">
                    {["ONCOLOGY", "HEMATOLOGY", "RARE_DISEASE"].map((a) => (
                      <label key={a} className="inline-flex items-center gap-1">
                        <input type="checkbox" checked={review.areas.includes(a)} onChange={(e) => setReview({ ...review, areas: e.target.checked ? [...review.areas, a] : review.areas.filter((x) => x !== a) })} />
                        {AREA_LABEL[a]}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
              <div>
                <Label>Reason (based on the {R.short} indication)</Label>
                <Textarea rows={2} value={review.reason} onChange={(e) => setReview({ ...review, reason: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setReview(null)}>Cancel</Button>
                <Button size="sm" variant="outline" disabled={save.isPending || review.reason.length < 3} onClick={() => save.mutate("REJECTED")}>Exclude from messaging</Button>
                <Button size="sm" disabled={save.isPending || review.reason.length < 3} onClick={() => save.mutate("APPROVED")}>Approve classification</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-ink-soft">{label}</dt>
      <dd className="mt-0.5 text-ink">{value === null || value === undefined || value === "" ? "—" : value}</dd>
    </div>
  );
}

export type { SyncRun };

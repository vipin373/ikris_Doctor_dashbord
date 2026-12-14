"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Building2, CalendarPlus, Check, MapPin, Plus, Search } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { Chip } from "@/components/kol";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { avatarColor, initials, type SchedDoctor } from "@/lib/scheduler";
import { cn } from "@/lib/utils";

const SPECIALTIES: [string, RegExp][] = [
  ["Oncology", /onc|cancer|tumou?r/i],
  ["Hematology", /h(a)?emat|blood|bmt/i],
  ["Nephrology", /nephro|kidney|renal/i],
  ["Neurology", /neuro/i],
  ["Genetics", /genet/i],
  ["Gastro / Hepatology", /gastro|hepat|liver|gi\b/i],
  ["Pulmonology", /pulmo|chest|respir/i],
  ["Immunology", /immun|rheum/i],
  ["Pediatrics", /p(a)?ed|child|neonat/i],
];
const QUICK: [string, string][] = [["Oncologists", "Oncology"], ["Hematologists", "Hematology"], ["Nephrologists", "Nephrology"], ["Neurologists", "Neurology"], ["Geneticists", "Genetics"]];

interface NewDoctor { id: number; doctor_name: string; specialty: string | null; sub_department: string | null; hospital: string | null; city: string | null; department: string; status: string | null }
type Row = { key: string; kind: "crm"; doc: SchedDoctor } | { key: string; kind: "new"; doc: NewDoctor };

function rowText(r: Row) {
  if (r.kind === "crm") return [r.doc.name, r.doc.specialty, r.doc.department, r.doc.institute, r.doc.city, r.doc.state].join(" ");
  return [r.doc.doctor_name, r.doc.specialty, r.doc.sub_department, r.doc.hospital, r.doc.city].join(" ");
}
function cityOf(r: Row) {
  return (r.kind === "crm" ? r.doc.city || r.doc.state : r.doc.city)?.trim() || null;
}

export default function DiscoveryPage() {
  const router = useRouter();
  const { me } = useAuth();
  const [q, setQ] = React.useState("");
  const [applied, setApplied] = React.useState("");
  const [spec, setSpec] = React.useState("all");
  const [city, setCity] = React.useState("all");
  const [source, setSource] = React.useState<"all" | "crm" | "new">("all");
  const [sel, setSel] = React.useState<Map<string, SchedDoctor>>(new Map());

  const canNew = !!me?.departments.includes("NPP");
  const crm = useQuery({ queryKey: ["sched-doctors"], queryFn: () => api.get<{ items: SchedDoctor[] }>("/scheduler/doctors"), staleTime: 120_000 });
  const fresh = useQuery({ queryKey: ["new-doctors"], queryFn: () => api.get<{ items: NewDoctor[] }>("/new-doctors"), enabled: canNew, staleTime: 120_000 });

  const rows: Row[] = React.useMemo(() => [
    ...(crm.data?.items ?? []).map((d) => ({ key: "c" + d.id, kind: "crm" as const, doc: d })),
    ...(fresh.data?.items ?? []).map((d) => ({ key: "n" + d.id, kind: "new" as const, doc: d })),
  ], [crm.data, fresh.data]);

  const cities = React.useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach((r) => { const c = cityOf(r); if (c) m.set(c, (m.get(c) ?? 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  }, [rows]);

  const results = React.useMemo(() => {
    const words = applied.toLowerCase().split(/\s+/).filter(Boolean);
    const re = SPECIALTIES.find(([l]) => l === spec)?.[1];
    return rows.filter((r) => {
      if (source !== "all" && r.kind !== source) return false;
      const text = rowText(r).toLowerCase();
      if (re && !re.test(text)) return false;
      if (city !== "all" && cityOf(r) !== city) return false;
      return words.every((w) => {
        const stem = w.length >= 4 ? SPECIALTIES.find(([, r]) => r.test(w))?.[1] : undefined;
        return stem ? stem.test(text) : text.includes(w);
      });
    });
  }, [rows, applied, spec, city, source]);

  const toggle = (d: SchedDoctor) => setSel((cur) => { const n = new Map(cur); if (n.has(d.id)) n.delete(d.id); else n.set(d.id, d); return n; });
  const visibleCrm = results.filter((r) => r.kind === "crm").slice(0, 120);
  const selectAll = () => setSel((cur) => { const n = new Map(cur); visibleCrm.forEach((r) => n.set(r.doc.id as string, r.doc as SchedDoctor)); return n; });
  const toScheduler = () => {
    try { sessionStorage.setItem("ikris.scheduler.add", JSON.stringify([...sel.keys()])); } catch { /* ignore */ }
    router.push("/scheduler");
  };
  const loading = crm.isLoading || (canNew && fresh.isLoading);

  return (
    <div>
      <PageHeader
        title="Doctor Discovery"
        description={`Search KOLs by specialty, city and hospital across your doctor database${canNew ? " and the New Doctors (Apollo) list" : ""}`}
        actions={<>
          <Button variant="outline" onClick={() => { setQ(""); setApplied(""); setSpec("all"); setCity("all"); setSel(new Map()); }}>Clear</Button>
          <Button disabled={!sel.size} onClick={toScheduler}><CalendarPlus className="h-4 w-4" /> Add Selected to Scheduler</Button>
        </>}
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-3">
          <form className="grid gap-2 md:grid-cols-[1fr_190px_170px_auto]" onSubmit={(e) => { e.preventDefault(); setApplied(q); }}>
            <Input value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value) setApplied(""); }} placeholder="Name, specialty, hospital or city — e.g. Oncologist Delhi" />
            <Select value={spec} onChange={(e) => setSpec(e.target.value)}>
              <option value="all">All Specialties</option>
              {SPECIALTIES.map(([l]) => <option key={l}>{l}</option>)}
            </Select>
            <Select value={city} onChange={(e) => setCity(e.target.value)}>
              <option value="all">All Cities</option>
              {cities.map((c) => <option key={c}>{c}</option>)}
            </Select>
            <Button type="submit"><Search className="h-4 w-4" /> Search</Button>
          </form>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] text-ink-soft">Quick search:</span>
            {QUICK.map(([l, s]) => <Chip key={l} on={spec === s} onClick={() => setSpec(spec === s ? "all" : s)}>{l}</Chip>)}
            {canNew && <>
              <span className="ml-2 mr-1 text-[11px] text-ink-soft">Source:</span>
              {([["all", "All"], ["crm", "My doctors"], ["new", "New (Apollo)"]] as const).map(([k, l]) => <Chip key={k} on={source === k} onClick={() => setSource(k)}>{l}</Chip>)}
            </>}
            <span className="ml-auto text-[11px] text-ink-soft">{loading ? "Loading…" : `${results.length} found · ${sel.size} selected`}</span>
            <Chip onClick={selectAll}>Select all shown</Chip>
          </div>

          {loading ? (
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-32" />)}</div>
          ) : results.length === 0 ? (
            <Card className="p-10 text-center text-[13px] text-ink-soft">No doctors match. Try a different specialty or city.</Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
              {results.slice(0, 160).map((r) => r.kind === "crm"
                ? <CrmCard key={r.key} d={r.doc} on={sel.has(r.doc.id)} onToggle={() => toggle(r.doc)} />
                : <NewCard key={r.key} d={r.doc} />)}
            </div>
          )}
          {results.length > 160 && <p className="text-center text-[11px] text-ink-soft">Showing 160 of {results.length}. Narrow the search to see the rest.</p>}
        </div>

        <div className="space-y-3 xl:sticky xl:top-[72px] xl:self-start">
          <Card className="p-4">
            <div className="section-label mb-1">Selected for import</div>
            <p className="text-[11.5px] text-ink-soft">{sel.size} doctor{sel.size === 1 ? "" : "s"} selected</p>
          </Card>
          <Card className="max-h-[480px] min-h-[200px] space-y-1.5 overflow-y-auto p-2.5">
            {sel.size === 0 ? <p className="p-4 text-center text-[11.5px] text-ink-soft">Click “+ Add” on a doctor card.</p>
              : [...sel.values()].map((d) => (
                <div key={d.id} className="flex items-center gap-2.5 rounded-lg border border-line bg-cream px-2.5 py-2">
                  <Av name={d.name} size={26} />
                  <div className="min-w-0 flex-1"><div className="truncate text-[12px] font-semibold text-ink">{d.name}</div><div className="truncate text-[10.5px] text-ink-soft">{[d.specialty, d.city].filter(Boolean).join(" - ")}</div></div>
                  <button type="button" onClick={() => toggle(d)} className="text-[11px] text-ink-soft hover:text-ink" aria-label="Remove">✕</button>
                </div>
              ))}
          </Card>
          <Button className="w-full" disabled={!sel.size} onClick={toScheduler}><Plus className="h-4 w-4" /> Add to Scheduler</Button>
        </div>
      </div>
    </div>
  );
}

function Av({ name, size = 38 }: { name: string; size?: number }) {
  return <span className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white" style={{ background: avatarColor(name), width: size, height: size, fontSize: size * 0.34 }}>{initials(name)}</span>;
}

function CrmCard({ d, on, onToggle }: { d: SchedDoctor; on: boolean; onToggle: () => void }) {
  const place = [d.city, d.state].filter(Boolean).join(", ");
  return (
    <Card className={cn("flex flex-col gap-1.5 p-3.5 transition-colors", on && "border-[#0099e6] bg-[rgba(0,118,198,0.1)] shadow-[0_0_0_1px_rgba(0,153,230,0.35)]")}>
      <div className="flex items-start gap-2.5">
        <Av name={d.name} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold leading-tight text-ink">{d.name}</div>
          <div className="mt-0.5 line-clamp-2 text-[11px] text-[#3db5f2]">{d.specialty || "Specialty not set"}</div>
        </div>
        {d.category && <Badge tone={d.category === "A" ? "brand" : d.category === "B" ? "sky" : "green"}>{d.category}</Badge>}
      </div>
      {d.institute && <div className="flex gap-1.5 text-[11px] text-ink-soft"><Building2 className="mt-0.5 h-3 w-3 shrink-0" /> <span className="line-clamp-2">{d.institute}</span></div>}
      {place && <div className="flex gap-1.5 text-[11px] text-ink-soft"><MapPin className="mt-0.5 h-3 w-3 shrink-0 text-[#e84545]" /> {place}</div>}
      <div className="mt-auto pt-1">
        <button type="button" onClick={onToggle}
          className={cn("rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold",
            on ? "border-[#0099e6] bg-[rgba(0,118,198,0.25)] text-[#3db5f2]" : "border-[rgba(0,153,230,0.35)] text-[#3db5f2] hover:bg-[rgba(0,118,198,0.15)]")}>
          {on ? <><Check className="mr-0.5 inline h-3 w-3" />Selected</> : "+ Add"}
        </button>
      </div>
    </Card>
  );
}

function NewCard({ d }: { d: NewDoctor }) {
  return (
    <Card className="flex flex-col gap-1.5 border-dashed p-3.5">
      <div className="flex items-start gap-2.5">
        <Av name={d.doctor_name} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold leading-tight text-ink">{d.doctor_name}</div>
          <div className="mt-0.5 line-clamp-2 text-[11px] text-[#3db5f2]">{d.specialty || d.sub_department || "Specialty not set"}</div>
        </div>
        <Badge tone="violet">New</Badge>
      </div>
      {d.hospital && <div className="flex gap-1.5 text-[11px] text-ink-soft"><Building2 className="mt-0.5 h-3 w-3 shrink-0" /> <span className="line-clamp-2">{d.hospital}</span></div>}
      {d.city && <div className="flex gap-1.5 text-[11px] text-ink-soft"><MapPin className="mt-0.5 h-3 w-3 shrink-0 text-[#e84545]" /> {d.city}</div>}
      <p className="mt-auto pt-1 text-[10.5px] text-ink-soft">New Doctors (Apollo) list{d.status ? ` · ${d.status}` : ""}. Add to the doctor sheet to schedule.</p>
    </Card>
  );
}

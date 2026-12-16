"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Check, GripVertical, Mail, MessageCircle, Plus, Save, Search, Trash2, Upload, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Dialog, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import {
  addDaysIST, avatarColor, GROUP_COLORS, initials, shortDate, ZONES,
  type DoctorGroup, type GroupColor, type RemindersResponse, type SchedDoctor, type ScheduledReminder, type Zone,
} from "@/lib/scheduler";
import { cn } from "@/lib/utils";
import { Chip, Section } from "@/components/kol";

const INTERVALS = [7, 15, 21, 30, 45, 60, 90];
type Filter = { cat: string; zone: string; sales: string; spec: string; q: string };

function Avatar({ name, size = 30 }: { name: string; size?: number }) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ background: avatarColor(name), width: size, height: size, fontSize: size * 0.36 }}>
      {initials(name)}
    </span>
  );
}

function CatBadge({ c }: { c: string | null }) {
  if (!c) return null;
  return <Badge tone={c === "A" ? "brand" : c === "B" ? "sky" : "violet"}>{c}</Badge>;
}

function docMeta(d: SchedDoctor) {
  return [d.specialty, d.salesperson, d.zone ?? d.city].filter(Boolean).join(" · ") || "—";
}

/* ---------- page ---------- */
export default function SchedulerPage() {
  const [tab, setTab] = React.useState<"schedule" | "groups">("schedule");
  const [dropped, setDropped] = React.useState<SchedDoctor[]>([]);
  const [groupId, setGroupId] = React.useState<string | null>(null);

  const doctors = useQuery({ queryKey: ["sched-doctors"], queryFn: () => api.get<{ items: SchedDoctor[] }>("/scheduler/doctors"), staleTime: 120_000 });
  const reminders = useQuery({ queryKey: ["sched-reminders"], queryFn: () => api.get<RemindersResponse>("/scheduler/reminders") });
  const groups = useQuery({ queryKey: ["sched-groups"], queryFn: () => api.get<DoctorGroup[]>("/scheduler/groups") });

  const byId = React.useMemo(() => new Map((doctors.data?.items ?? []).map((d) => [d.id, d])), [doctors.data]);
  const add = React.useCallback((docs: SchedDoctor[]) => {
    setDropped((cur) => {
      const have = new Set(cur.map((d) => d.id));
      const next = [...cur, ...docs.filter((d) => !have.has(d.id))];
      if (docs.length > 1) toast.success(`${next.length - cur.length} doctors added to the drop zone`);
      return next;
    });
  }, []);

  // Doctors picked on the Doctor Discovery page arrive through sessionStorage.
  React.useEffect(() => {
    if (!doctors.data) return;
    try {
      const raw = sessionStorage.getItem("ikris.scheduler.add");
      if (!raw) return;
      sessionStorage.removeItem("ikris.scheduler.add");
      const ids: string[] = JSON.parse(raw);
      const docs = ids.map((id) => byId.get(id)).filter(Boolean) as SchedDoctor[];
      if (docs.length) { add(docs); setTab("schedule"); }
    } catch { /* ignore */ }
  }, [doctors.data, byId, add]);

  const c = reminders.data?.counts;
  const sent = useQuery({ queryKey: ["sched-sent"], queryFn: () => api.get<SentHistory>("/scheduler/sent-history"), staleTime: 120_000 });
  const t = sent.data?.totals;
  return (
    <div>
      <PageHeader
        title="Reminder Scheduler"
        description="Pick doctors, choose when to remind, save groups. Nothing is sent from here — messages still go through preview and approval."
        actions={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-line bg-[#0f1e38] px-4 py-2 text-[12px] text-ink-soft">
            <span className="flex items-center gap-1"><Mail className="h-3.5 w-3.5 text-[#3db5f2]" /> Total Email <b className="ml-1 text-ink">{t ? t.EMAIL.messages.toLocaleString("en-IN") : "–"}</b></span>
            <span className="flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5 text-[#3ddcb1]" /> Total WhatsApp <b className="ml-1 text-ink">{t ? t.WHATSAPP.messages.toLocaleString("en-IN") : "–"}</b></span>
            <span className="h-4 w-px bg-line" />
            <span>Scheduled <b className="ml-1 text-ink">{c?.scheduled ?? "–"}</b></span>
            <span>Pending <b className="ml-1 text-ink">{c?.pending ?? "–"}</b></span>
            <span>Overdue <b className={cn("ml-1", c?.overdue ? "text-[#f07f7f]" : "text-ink")}>{c?.overdue ?? "–"}</b></span>
          </div>
        }
      />

      <div className="mb-4 flex gap-1 border-b border-line">
        {([["schedule", "Schedule Reminders"], ["groups", "Saved Groups"]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={cn("-mb-px border-b-2 px-4 py-2.5 text-[13px] font-semibold transition-colors",
              tab === k ? "border-[#0099e6] text-[#3db5f2]" : "border-transparent text-ink-soft hover:text-ink")}>
            {l}{k === "groups" && groups.data?.length ? <span className="ml-1.5 text-ink-soft">({groups.data.length})</span> : null}
          </button>
        ))}
      </div>

      {doctors.error ? <ErrorState error={doctors.error} onRetry={() => doctors.refetch()} /> : tab === "schedule" ? (
        <ScheduleTab doctors={doctors.data?.items} loading={doctors.isLoading} dropped={dropped} setDropped={setDropped}
          add={add} reminders={reminders.data} groupId={groupId} setGroupId={setGroupId} />
      ) : (
        <GroupsTab groups={groups.data} loading={groups.isLoading} doctors={doctors.data?.items ?? []} byId={byId}
          onLoad={(g) => { add(g.doctor_ids.map((id) => byId.get(id)).filter(Boolean) as SchedDoctor[]); setGroupId(g.id); setTab("schedule"); }} />
      )}
    </div>
  );
}

/* ---------- schedule tab ---------- */
function ScheduleTab({ doctors, loading, dropped, setDropped, add, reminders, groupId, setGroupId }: {
  doctors?: SchedDoctor[]; loading: boolean; dropped: SchedDoctor[]; setDropped: React.Dispatch<React.SetStateAction<SchedDoctor[]>>;
  add: (d: SchedDoctor[]) => void; reminders?: RemindersResponse; groupId: string | null; setGroupId: (id: string | null) => void;
}) {
  const qc = useQueryClient();
  // Email sequence: Email 1 is required, Email 2 / 3 optional. Each interval counts from the previous email.
  const [steps, setSteps] = React.useState<{ on: boolean; days: number; custom: string }[]>([
    { on: true, days: 7, custom: "" }, { on: false, days: 15, custom: "" }, { on: false, days: 30, custom: "" },
  ]);
  const [ch, setCh] = React.useState({ wa: true, em: true });
  const [readListen, setReadListen] = React.useState(true);
  const [reRemind, setReRemind] = React.useState("15");
  const [f, setF] = React.useState<Filter>({ cat: "all", zone: "all", sales: "all", spec: "", q: "" });
  const [over, setOver] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const [saveGroup, setSaveGroup] = React.useState(false);

  const all = React.useMemo(() => doctors ?? [], [doctors]);
  const salespeople = React.useMemo(() => {
    const m = new Map<string, number>();
    all.forEach((d) => d.salesperson && m.set(d.salesperson, (m.get(d.salesperson) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
  }, [all]);

  const filtered = React.useMemo(() => {
    const spec = f.spec.trim().toLowerCase();
    const q = f.q.trim().toLowerCase();
    return all.filter((d) =>
      (f.cat === "all" || (f.cat === "none" ? !d.category : d.category === f.cat)) &&
      (f.zone === "all" || d.zone === f.zone) &&
      (f.sales === "all" || d.salesperson === f.sales) &&
      (!spec || (d.specialty ?? "").toLowerCase().includes(spec) || (d.department ?? "").toLowerCase().replace("_", " ").includes(spec)) &&
      (!q || d.name.toLowerCase().includes(q) || (d.institute ?? "").toLowerCase().includes(q) || (d.city ?? "").toLowerCase().includes(q)));
  }, [all, f]);

  const stepDays = (st: { days: number; custom: string }) => (st.custom ? Math.max(1, Math.min(730, Number(st.custom) || 0)) : st.days);
  const activeSteps = steps.filter((st, i) => i === 0 || (st.on && steps.slice(0, i).every((x, j) => j === 0 || x.on)));
  const dueDates = activeSteps.reduce<Date[]>((acc, st) => {
    const prev = acc.length ? acc[acc.length - 1] : addDaysIST(0);
    const d = new Date(prev); d.setDate(d.getDate() + stepDays(st)); return [...acc, d];
  }, []);
  const interval = stepDays(steps[0]);
  const due = dueDates[0];
  const setStep = (i: number, patch: Partial<{ on: boolean; days: number; custom: string }>) =>
    setSteps((cur) => cur.map((x, j) => (j === i ? { ...x, ...patch } : j > i && patch.on === false ? { ...x, on: false } : x)));
  const channels = [ch.wa && "WHATSAPP", ch.em && "EMAIL"].filter(Boolean) as ("WHATSAPP" | "EMAIL")[];
  const inDrop = React.useMemo(() => new Set(dropped.map((d) => d.id)), [dropped]);
  const byId = React.useMemo(() => new Map(all.map((d) => [d.id, d])), [all]);

  const schedule = useMutation({
    mutationFn: () => api.post<{ created: number; skipped_existing: number; due_date: string; due_dates: string[] }>("/scheduler/reminders", {
      doctor_ids: dropped.map((d) => d.id), interval_days: interval, channels, include_read_listen: readListen,
      steps: activeSteps.length > 1 ? activeSteps.map((st) => ({ interval_days: stepDays(st) })) : null,
      re_remind_days: reRemind ? Number(reRemind) : null, group_id: groupId,
    }),
    onSuccess: (r) => {
      toast.success(`${r.created} reminder(s) scheduled for ${r.due_dates.map((x) => shortDate(x)).join(", ")}${r.skipped_existing ? ` · ${r.skipped_existing} already scheduled that day` : ""}`);
      setConfirm(false); setDropped([]); setGroupId(null);
      qc.invalidateQueries({ queryKey: ["sched-reminders"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not schedule"),
  });

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); setOver(false);
    const id = e.dataTransfer.getData("text/doctor-id");
    const d = all.find((x) => x.id === id);
    if (d) add([d]);
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-4">
        <Section title="Reminder interval · email sequence">
          <div className="space-y-2.5">
            {steps.map((st, i) => {
              const active = i === 0 || (st.on && steps.slice(1, i).every((x) => x.on));
              const di = activeSteps.indexOf(st);
              const canOn = i === 0 || steps.slice(1, i).every((x) => x.on);
              return (
                <div key={i} className={cn("flex flex-wrap items-center gap-1.5 rounded-lg border px-3 py-2",
                  active ? "border-[#253a60] bg-[rgba(0,118,198,0.06)]" : "border-dashed border-line opacity-70")}>
                  <button type="button" disabled={i === 0 || !canOn} onClick={() => setStep(i, { on: !st.on })}
                    className={cn("mr-1 flex h-7 w-[92px] items-center justify-center gap-1.5 rounded-md text-[12px] font-bold",
                      active ? "bg-[#0076c6] text-white" : "border border-line text-ink-soft hover:text-ink")}>
                    <Mail className="h-3.5 w-3.5" /> Email {i + 1}
                  </button>
                  {active ? (<>
                    {INTERVALS.map((d) => <Chip key={d} on={!st.custom && st.days === d} onClick={() => setStep(i, { days: d, custom: "" })}>{d}d</Chip>)}
                    <input value={st.custom} onChange={(e) => setStep(i, { custom: e.target.value.replace(/\D/g, "").slice(0, 3) })} placeholder="N"
                      className="h-7 w-12 rounded-lg border border-line bg-cream px-2 text-center text-[12px] text-ink outline-none focus:border-[#0099e6]" />
                    <span className="text-[11px] text-ink-soft">days {i === 0 ? "from today" : `after Email ${i}`}</span>
                    <span className="ml-auto font-display text-[16px] text-[#3db5f2]">{di >= 0 ? shortDate(dueDates[di]) : ""}</span>
                  </>) : (
                    <span className="text-[11.5px] text-ink-soft">{canOn ? `Click to add a follow-up email after Email ${i}` : `Add Email ${i} first`}</span>
                  )}
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-[12px] text-ink-soft">
            {activeSteps.length} email{activeSteps.length > 1 ? "s" : ""} per doctor · first on <span className="font-display text-[16px] text-[#3db5f2]">{shortDate(due)}</span>
            {activeSteps.length > 1 && <> · last on <span className="font-display text-[16px] text-[#3db5f2]">{shortDate(dueDates[dueDates.length - 1])}</span></>}
          </p>
        </Section>

        <SentBefore byId={byId} add={add} />

        <Section title="Bulk select doctors">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] text-ink-soft">By Zone:</span>
            {ZONES.map((z) => (
              <Chip key={z} onClick={() => add(all.filter((d) => d.zone === z))}>🌐 All {z} <span className="ml-1 text-ink-soft">{all.filter((d) => d.zone === z).length}</span></Chip>
            ))}
            <span className="ml-2 mr-1 text-[11px] text-ink-soft">By Class:</span>
            {(["A", "B", "C"] as const).map((k) => (
              <Chip key={k} onClick={() => add(all.filter((d) => d.category === k))}>{k === "A" ? "⭐ " : ""}All Class {k}</Chip>
            ))}
            <Chip onClick={() => add(filtered)}><Plus className="mr-0.5 inline h-3 w-3" />All filtered ({filtered.length})</Chip>
            <Chip onClick={() => { setDropped([]); setGroupId(null); }}><X className="mr-0.5 inline h-3 w-3" />Clear</Chip>
          </div>

          <div className="mt-4 border-t border-line pt-4">
            <div className="section-label mb-3">Delivery channels</div>
            <div className="grid grid-cols-2 gap-2.5">
              {([["wa", "WhatsApp", MessageCircle], ["em", "Email", Mail]] as const).map(([k, l, Icon]) => (
                <button key={k} type="button" onClick={() => setCh((s) => ({ ...s, [k]: !s[k] }))}
                  className={cn("flex flex-col items-center justify-center gap-1.5 rounded-xl border py-4 text-[12.5px] font-semibold transition-colors",
                    ch[k] ? "border-[#0099e6] bg-[rgba(0,118,198,0.12)] text-ink shadow-[0_0_0_1px_rgba(0,153,230,0.25)]" : "border-line text-ink-soft hover:border-[#253a60]")}>
                  <Icon className={cn("h-5 w-5", ch[k] ? (k === "wa" ? "text-[#3ddcb1]" : "text-[#3db5f2]") : "")} />
                  {l}
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-[12px] text-ink-soft">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={readListen} onChange={(e) => setReadListen(e.target.checked)} />
                Include <b className="text-ink">READ</b> &amp; <b className="text-ink">LISTEN</b> options
              </label>
              <label className="flex items-center gap-2">
                Re-remind if no response in
                <input value={reRemind} onChange={(e) => setReRemind(e.target.value.replace(/\D/g, "").slice(0, 3))}
                  className="h-7 w-12 rounded-md border border-line bg-cream px-1.5 text-center text-[12px] text-ink outline-none focus:border-[#0099e6]" />
                days
              </label>
            </div>
          </div>
        </Section>

        <Section title="Drop zone" right={<span className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">{dropped.length} doctors</span>}>
          <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}
            className={cn("max-h-[360px] min-h-[120px] space-y-1.5 overflow-y-auto rounded-xl border border-dashed p-2 transition-colors",
              over ? "border-[#0099e6] bg-[rgba(0,118,198,0.08)]" : "border-[#253a60]")}>
            {dropped.length === 0 ? (
              <div className="flex h-[100px] flex-col items-center justify-center text-center text-[12px] text-ink-soft">
                <Upload className="mb-1.5 h-5 w-5 opacity-50" />
                <span>Drag doctors here from the list, click <span className="font-bold text-ink">+</span>, or use the bulk buttons above.</span>
              </div>
            ) : dropped.map((d) => (
              <div key={d.id} className="flex items-center gap-2.5 rounded-lg border border-line bg-cream px-3 py-2">
                <Avatar name={d.name} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-semibold text-ink">{d.name}</div>
                  <div className="truncate text-[10.5px] text-ink-soft">{docMeta(d)}</div>
                </div>
                {!d.has_whatsapp && ch.wa && <Badge tone="amber" title="No WhatsApp number">No WA</Badge>}
                {!d.has_email && ch.em && <Badge tone="amber" title="No email address">No email</Badge>}
                <CatBadge c={d.category} />
                <button type="button" onClick={() => setDropped((cur) => cur.filter((x) => x.id !== d.id))} className="rounded p-1 text-ink-soft hover:text-ink" aria-label="Remove">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button variant="outline" size="sm" disabled={!dropped.length} onClick={() => setSaveGroup(true)}><Save className="h-3.5 w-3.5" /> Save as group</Button>
            <Button size="sm" disabled={!dropped.length || !channels.length} onClick={() => setConfirm(true)}>
              <CalendarCheck className="h-3.5 w-3.5" /> Schedule {dropped.length || ""} reminder{dropped.length === 1 ? "" : "s"}
            </Button>
          </div>
        </Section>

        <ScheduledList data={reminders} />
      </div>

      <div className="space-y-4 xl:sticky xl:top-[72px] xl:self-start">
        <Section title="Filter doctors">
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-ink-muted">Category</div>
              <div className="flex flex-wrap gap-1.5">
                {[["all", "All"], ["A", "A"], ["B", "B"], ["C", "C"], ["none", "Not set"]].map(([v, l]) => (
                  <Chip key={v} on={f.cat === v} onClick={() => setF({ ...f, cat: v })}>{l}</Chip>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-ink-muted">Zone</div>
              <div className="flex flex-wrap gap-1.5">
                <Chip on={f.zone === "all"} onClick={() => setF({ ...f, zone: "all" })}>All</Chip>
                {ZONES.map((z) => <Chip key={z} on={f.zone === z} onClick={() => setF({ ...f, zone: z })}>{z[0]}</Chip>)}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-ink-muted">Salesperson</div>
              <div className="flex max-h-[76px] flex-wrap gap-1.5 overflow-y-auto pr-1">
                <Chip on={f.sales === "all"} onClick={() => setF({ ...f, sales: "all" })}>All</Chip>
                {salespeople.map((s) => <Chip key={s} on={f.sales === s} onClick={() => setF({ ...f, sales: s })}>{s}</Chip>)}
              </div>
            </div>
            <Input value={f.spec} onChange={(e) => setF({ ...f, spec: e.target.value })} placeholder="Specialty / therapy area…" />
          </div>
        </Section>

        <Card className="overflow-hidden">
          <div className="p-4 pb-2">
            <div className="section-label mb-3">Doctor list</div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-soft" />
              <Input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Search name, hospital, city…" className="pl-8" />
            </div>
            <div className="mt-2 text-[11px] text-ink-soft">{loading ? "Loading…" : `${filtered.length} doctors`}</div>
          </div>
          <div className="max-h-[460px] overflow-y-auto border-t border-line">
            {loading ? <div className="space-y-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-11" />)}</div>
              : filtered.length === 0 ? <p className="p-4 text-center text-[12px] text-ink-soft">No doctors match these filters.</p>
              : filtered.slice(0, 250).map((d) => (
                <div key={d.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/doctor-id", d.id)}
                  className={cn("group flex cursor-grab items-center gap-2.5 border-b border-line/60 px-3 py-2 hover:bg-cream", inDrop.has(d.id) && "opacity-45")}>
                  <GripVertical className="h-3.5 w-3.5 shrink-0 text-ink-soft opacity-40" />
                  <Avatar name={d.name} size={28} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-semibold text-ink">{d.name}</div>
                    <div className="truncate text-[10.5px] text-ink-soft">{[d.specialty, d.city].filter(Boolean).join(" · ") || "—"}</div>
                  </div>
                  <CatBadge c={d.category} />
                  <button type="button" disabled={inDrop.has(d.id)} onClick={() => add([d])} aria-label="Add to drop zone"
                    className="rounded-md p-1 text-ink-soft hover:bg-[rgba(0,118,198,0.18)] hover:text-[#3db5f2] disabled:opacity-30">
                    {inDrop.has(d.id) ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  </button>
                </div>
              ))}
            {filtered.length > 250 && <p className="p-3 text-center text-[11px] text-ink-soft">Showing 250 of {filtered.length}. Narrow the filters, or use “All filtered”.</p>}
          </div>
        </Card>
      </div>

      <Dialog open={confirm} onOpenChange={setConfirm} title="Confirm schedule" wide
        description={`${dropped.length} doctor(s) · ${dueDates.map((d, i) => (dueDates.length > 1 ? `Email ${i + 1}: ` : "") + shortDate(d)).join(" · ")} · via ${channels.map((x) => (x === "WHATSAPP" ? "WhatsApp" : "Email")).join(" + ")}${reRemind ? ` · re-remind in ${reRemind}d` : ""}`}
        footer={<>
          <Button variant="outline" onClick={() => setConfirm(false)}>Cancel</Button>
          <Button onClick={() => schedule.mutate()} disabled={schedule.isPending}><CalendarCheck className="h-4 w-4" /> {schedule.isPending ? "Scheduling…" : "Confirm schedule"}</Button>
        </>}>
        <p className="mb-3 text-[12px] text-ink-soft">This only creates dated reminders. No message is sent; when they are due, send them from Drug Updates after preview and approval.</p>
        <div className="max-h-[320px] space-y-1.5 overflow-y-auto">
          {dropped.map((d) => (
            <div key={d.id} className="flex items-center gap-2.5 rounded-lg border border-line bg-cream px-3 py-1.5">
              <Avatar name={d.name} size={26} />
              <div className="min-w-0 flex-1"><div className="truncate text-[12px] font-semibold text-ink">{d.name}</div><div className="truncate text-[10.5px] text-ink-soft">{docMeta(d)}</div></div>
              <CatBadge c={d.category} />
            </div>
          ))}
        </div>
      </Dialog>

      <GroupDialog open={saveGroup} onOpenChange={setSaveGroup} doctorIds={dropped.map((d) => d.id)} />
    </div>
  );
}

/* ---------- scheduled reminders list ---------- */
function ScheduledList({ data }: { data?: RemindersResponse }) {
  const qc = useQueryClient();
  const [filter, setFilter] = React.useState<"all" | "overdue" | "PENDING" | "IN_CAMPAIGN" | "SENT">("all");
  const setStatus = useMutation({
    mutationFn: (p: { id: string; status: "SENT" | "CANCELLED" | "PENDING" }) => api.put(`/scheduler/reminders/${p.id}`, { status: p.status }),
    onSuccess: (_, p) => { toast.success(p.status === "SENT" ? "Marked as sent" : p.status === "CANCELLED" ? "Reminder cancelled" : "Back to pending"); qc.invalidateQueries({ queryKey: ["sched-reminders"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not update"),
  });
  const today = data?.today ?? "";
  const stateOf = (r: ScheduledReminder) => (r.status === "PENDING" && r.due_date < today ? "overdue" : r.status);
  const items = (data?.items ?? []).filter((r) => filter === "all" || stateOf(r) === filter);
  const tone: Record<string, string> = { overdue: "#e84545", PENDING: "#f5a623", IN_CAMPAIGN: "#0099e6", SENT: "#00c896" };
  const label: Record<string, string> = { overdue: "Overdue", PENDING: "Pending", IN_CAMPAIGN: "In campaign", SENT: "Sent" };

  return (
    <Section title="Scheduled reminders" right={
      <div className="flex flex-wrap gap-1">
        {(["all", "overdue", "PENDING", "IN_CAMPAIGN", "SENT"] as const).map((k) => (
          <Chip key={k} on={filter === k} onClick={() => setFilter(k)} className="h-6 px-2.5 text-[10.5px]">{k === "all" ? "All" : label[k]}</Chip>
        ))}
      </div>}>
      {!data ? <Skeleton className="h-20" /> : items.length === 0 ? (
        <p className="py-6 text-center text-[12px] text-ink-soft">{data.items.length ? "No reminders match." : "Nothing scheduled yet. Add doctors to the drop zone and press Schedule."}</p>
      ) : (
        <div className="max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
          {items.map((r) => {
            const st = stateOf(r);
            const d = new Date(r.due_date + "T00:00:00");
            return (
              <div key={r.id} className="flex items-center gap-3 rounded-lg border border-line bg-cream px-3 py-2" style={{ borderLeft: `3px solid ${tone[st]}` }}>
                <div className="w-10 shrink-0 text-center">
                  <div className="font-display text-[20px] leading-none text-ink">{d.getDate()}</div>
                  <div className="text-[9.5px] uppercase tracking-wide text-ink-soft">{d.toLocaleDateString("en-GB", { month: "short" })}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-semibold text-ink">{r.doctor?.name ?? "Doctor not visible"}</div>
                  <div className="truncate text-[10.5px] text-ink-soft">
                    {r.doctor ? docMeta(r.doctor) : ""} · {r.channels.map((c) => (c === "WHATSAPP" ? "WhatsApp" : "Email")).join(" + ")}
                    {r.step_label ? ` · ${r.step_label}` : ""}{r.include_read_listen ? " · Read & Listen" : ""}{r.re_remind_days ? ` · re-remind ${r.re_remind_days}d` : ""}
                  </div>
                </div>
                <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ color: tone[st], background: `${tone[st]}22` }}>{label[st]}</span>
                {(r.status === "PENDING" || r.status === "IN_CAMPAIGN") && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => setStatus.mutate({ id: r.id, status: "SENT" })}><Check className="h-3 w-3" /> Sent</Button>
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => setStatus.mutate({ id: r.id, status: "CANCELLED" })}><X className="h-3 w-3" /></Button>
                  </div>
                )}
                {r.status === "SENT" && (
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => setStatus.mutate({ id: r.id, status: "PENDING" })}>Undo</Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Section>
  );
}

/* ---------- groups ---------- */
function GroupDialog({ open, onOpenChange, doctorIds, doctors }: {
  open: boolean; onOpenChange: (o: boolean) => void; doctorIds?: string[]; doctors?: SchedDoctor[];
}) {
  const qc = useQueryClient();
  const [name, setName] = React.useState("");
  const [zone, setZone] = React.useState("");
  const [cat, setCat] = React.useState("");
  const [color, setColor] = React.useState<GroupColor>("blue");
  const fromFilters = !doctorIds;
  const ids = React.useMemo(() => doctorIds ?? (doctors ?? []).filter((d) => (!zone || d.zone === zone) && (!cat || d.category === cat)).map((d) => d.id), [doctorIds, doctors, zone, cat]);

  const save = useMutation({
    mutationFn: () => api.post<DoctorGroup>("/scheduler/groups", {
      name: name.trim(), color, doctor_ids: ids,
      description: fromFilters ? `${zone || "All zones"} · ${cat ? "Category " + cat : "All categories"}` : "Saved from the drop zone",
      filters: fromFilters ? { zone: zone || undefined, category: cat || undefined } : {},
    }),
    onSuccess: (g) => { toast.success(`Group “${g.name}” saved with ${g.doctor_ids.length} doctors`); qc.invalidateQueries({ queryKey: ["sched-groups"] }); onOpenChange(false); setName(""); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not save the group"),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={fromFilters ? "Create New Group" : "Save as group"}
      description={fromFilters ? "Build a doctor group with filters" : `${ids.length} doctors from the drop zone`}
      footer={<>
        <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button disabled={!name.trim() || !ids.length || save.isPending} onClick={() => save.mutate()}>{fromFilters ? "Create Group" : "Save group"}</Button>
      </>}>
      <div className="space-y-3">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Group name" maxLength={120} autoFocus />
        <div className="flex flex-wrap gap-2">
          {fromFilters && <>
            <Select value={zone} onChange={(e) => setZone(e.target.value)} className="w-auto">
              <option value="">Any Zone</option>{ZONES.map((z) => <option key={z}>{z}</option>)}
            </Select>
            <Select value={cat} onChange={(e) => setCat(e.target.value)} className="w-auto">
              <option value="">Any Category</option><option value="A">Category A</option><option value="B">Category B</option><option value="C">Category C</option>
            </Select>
          </>}
          <Select value={color} onChange={(e) => setColor(e.target.value as GroupColor)} className="w-auto">
            {Object.keys(GROUP_COLORS).map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}
          </Select>
        </div>
        {fromFilters && <p className="text-[11.5px] text-ink-soft">{ids.length} doctors match.</p>}
      </div>
    </Dialog>
  );
}

function GroupsTab({ groups, loading, doctors, byId, onLoad }: {
  groups?: DoctorGroup[]; loading: boolean; doctors: SchedDoctor[]; byId: Map<string, SchedDoctor>; onLoad: (g: DoctorGroup) => void;
}) {
  const qc = useQueryClient();
  const [sel, setSel] = React.useState<string | null>(null);
  const [create, setCreate] = React.useState(false);
  const g = groups?.find((x) => x.id === sel) ?? null;
  const del = useMutation({
    mutationFn: (id: string) => api.del(`/scheduler/groups/${id}`),
    onSuccess: () => { toast.success("Group deleted"); setSel(null); qc.invalidateQueries({ queryKey: ["sched-groups"] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not delete"),
  });
  const members = g ? g.doctor_ids.map((id) => byId.get(id)).filter(Boolean) as SchedDoctor[] : [];

  return (
    <div className="grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
      <Section title="Saved groups">
        <Button className="mb-3 w-full" onClick={() => setCreate(true)}><Plus className="h-4 w-4" /> Create New Group</Button>
        {loading ? <Skeleton className="h-24" /> : !groups?.length ? (
          <p className="py-6 text-center text-[12px] text-ink-soft">No groups yet. Create one from filters, or save the drop zone as a group.</p>
        ) : (
          <div className="space-y-1.5">
            {groups.map((x) => (
              <button key={x.id} type="button" onClick={() => setSel(x.id)}
                className={cn("flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
                  sel === x.id ? "border-[#0099e6] bg-[rgba(0,118,198,0.12)]" : "border-line bg-cream hover:border-[#253a60]")}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: GROUP_COLORS[x.color] }} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-ink">{x.name}</div>
                  <div className="truncate text-[10.5px] text-ink-soft">{x.doctor_ids.length} doctors · {x.description ?? ""}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </Section>

      <Card className="min-h-[360px] p-4">
        {!g ? <EmptyState icon={Users} title="Select a group" description="Pick a group on the left to see its doctors." /> : (
          <div>
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full" style={{ background: GROUP_COLORS[g.color] }} />
                  <h2 className="font-display text-[22px] text-ink">{g.name}</h2>
                </div>
                <p className="text-[11.5px] text-ink-soft">{g.doctor_ids.length} doctors · {g.description} · created {shortDate(g.created_at.slice(0, 10))}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => onLoad(g)}><Upload className="h-3.5 w-3.5" /> Load into scheduler</Button>
                <Button size="sm" variant="danger" onClick={() => del.mutate(g.id)} disabled={del.isPending}><Trash2 className="h-3.5 w-3.5" /> Delete</Button>
              </div>
            </div>
            <div className="grid gap-1.5 md:grid-cols-2">
              {members.map((d) => (
                <div key={d.id} className="flex items-center gap-2.5 rounded-lg border border-line bg-cream px-3 py-2">
                  <Avatar name={d.name} size={26} />
                  <div className="min-w-0 flex-1"><div className="truncate text-[12px] font-semibold text-ink">{d.name}</div><div className="truncate text-[10.5px] text-ink-soft">{docMeta(d)}</div></div>
                  <CatBadge c={d.category} />
                </div>
              ))}
            </div>
            {members.length < g.doctor_ids.length && (
              <p className="mt-3 text-[11px] text-ink-soft">{g.doctor_ids.length - members.length} doctor(s) in this group are not visible to your account.</p>
            )}
          </div>
        )}
      </Card>
      <GroupDialog open={create} onOpenChange={setCreate} doctors={doctors} />
    </div>
  );
}

/* ---------- already sent (real communication log) ---------- */
interface SentItem { label: string; channel: string; department: string; last_sent: string | null; sent_doctor_ids: string[]; no_reply_doctor_ids: string[]; replied: number; failed: number; sent_messages: number }
interface SentHistory { items: SentItem[]; totals: Record<"EMAIL" | "WHATSAPP", { messages: number; doctors: number }> }

function SentBefore({ byId, add }: { byId: Map<string, SchedDoctor>; add: (d: SchedDoctor[]) => void }) {
  const { data, isLoading } = useQuery({ queryKey: ["sched-sent"], queryFn: () => api.get<SentHistory>("/scheduler/sent-history"), staleTime: 120_000 });
  const pick = (ids: string[]) => add(ids.map((id) => byId.get(id)).filter(Boolean) as SchedDoctor[]);
  return (
    <Section title="Already sent · pick doctors for the next email" right={<span className="text-[10.5px] text-ink-soft">From your real send log</span>}>
      {isLoading ? <Skeleton className="h-16" /> : !data?.items.length ? <p className="text-[12px] text-ink-soft">No sent emails or WhatsApp messages recorded yet.</p> : (
        <div className="grid gap-2 md:grid-cols-2">
          {data.items.map((it) => (
            <div key={it.label + it.channel + it.department} className="rounded-lg border border-line bg-cream px-3 py-2.5">
              <div className="flex items-center gap-2">
                {it.channel === "WHATSAPP" ? <MessageCircle className="h-3.5 w-3.5 text-[#3ddcb1]" /> : <Mail className="h-3.5 w-3.5 text-[#3db5f2]" />}
                <span className="truncate text-[12.5px] font-semibold text-ink">{it.label}</span>
                <span className="ml-auto shrink-0 text-[10px] text-ink-soft">{it.department === "NPP" ? "NPP" : "Rare"}</span>
              </div>
              <div className="mt-1 flex items-baseline gap-3 text-[11px] text-ink-soft">
                <span><b className="font-display text-[18px] font-normal text-ink">{it.sent_doctor_ids.length}</b> doctors</span>
                <span><b className="text-[#3ddcb1]">{it.replied}</b> replied</span>
                <span><b className="text-ink-muted">{it.no_reply_doctor_ids.length}</b> no reply</span>
                {it.last_sent && <span className="ml-auto">last {shortDate(it.last_sent.slice(0, 10))}</span>}
              </div>
              <div className="mt-2 flex gap-1.5">
                <Chip className="h-6 px-2.5 text-[10.5px]" onClick={() => pick(it.no_reply_doctor_ids)}>+ No reply ({it.no_reply_doctor_ids.length})</Chip>
                <Chip className="h-6 px-2.5 text-[10.5px]" onClick={() => pick(it.sent_doctor_ids)}>+ All sent</Chip>
              </div>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

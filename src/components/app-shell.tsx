"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import {
  CalendarClock, Microscope, UserSearch,
  Activity, AlertTriangle, BarChart3, Bell, Briefcase, Cake, CalendarDays, ChevronDown, ChevronsLeft, ChevronsRight, Dna, FileSpreadsheet,
  FileText, Globe2, HeartPulse, Inbox, LayoutDashboard, LayoutGrid, LogOut, Loader2, Menu, MessageSquareHeart, RefreshCw, Search, Send, Shield, Sparkles, Stethoscope,
  UserPlus, Users, X,
} from "lucide-react";
import { useAuth } from "./auth-provider";
import { api } from "@/lib/api";
import type { DoctorRow, Facets, Paged } from "@/lib/types";
import { cn, DEPARTMENT_LABEL, formatDateTime, number, slugify } from "@/lib/utils";
import { MicButton } from "@/components/voice";
import { Badge, departmentTone } from "./ui/badge";
import { Button } from "./ui/button";
import { daysAgo, type RemindersData } from "./reminders-shared";

type NavItem = { href: string; label: string; icon?: React.ComponentType<{ className?: string }>; children?: NavItem[] };

function useNav(): NavItem[] {
  const { me } = useAuth();
  const { data: facets } = useQuery({ queryKey: ["facets"], queryFn: () => api.get<Facets>("/doctors/facets"), enabled: !!me });
  if (!me) return [];
  const subs = (dept: string) =>
    (facets?.sub_departments ?? [])
      .filter((s) => s.department === dept)
      .map((s) => ({ href: `/${dept === "NPP" ? "npp" : "rare-diseases"}/${slugify(s.value)}`, label: s.value }));

  const items: NavItem[] = [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/reminders", label: "Reminders", icon: Bell },
    { href: "/scheduler", label: "Reminder Scheduler", icon: CalendarClock },
    { href: "/discovery", label: "Doctor Discovery", icon: UserSearch },
    { href: "/doctors", label: "Doctors", icon: Stethoscope },
  ];
  if (me.departments.includes("NPP")) {
    const npp = subs("NPP");
    items.push({
      href: "/npp", label: "NPP", icon: HeartPulse,
      children: npp.length ? npp : [{ href: "/npp/oncology", label: "Oncology" }, { href: "/npp/hematology", label: "Hematology" }],
    });
  }
  if (me.departments.includes("RARE_DISEASES")) {
    items.push({ href: "/rare-diseases", label: "Rare Diseases", icon: Dna, children: subs("RARE_DISEASES") });
  }
  if (me.departments.includes("NPP")) {
    items.push(
      { href: "/npp/categories", label: "NPP Categories", icon: LayoutGrid },
      { href: "/npp/groups", label: "NPP Groups", icon: Users },
      { href: "/npp/outreach", label: "NPP Campaigns", icon: Send },
      { href: "/npp/inbox", label: "NPP Replies", icon: Inbox },
      { href: "/npp/analytics", label: "NPP Analytics", icon: BarChart3 },
      { href: "/new-doctors", label: "New Doctors", icon: UserPlus },
    );
  }
  items.push(
    {
      href: "/drug-workspace", label: "Drug Intelligence · FDA EMA PMDA", icon: Microscope,
      children: [
        { href: "/drug-workspace", label: "All regulators · auto template" },
        { href: "/fda", label: "FDA workspace" },
        { href: "/ema", label: "EMA workspace" },
        { href: "/pmda", label: "PMDA workspace" },
      ],
    },
    {
      href: "/drug-intel", label: "International Drug Intelligence", icon: Globe2,
      children: [
        { href: "/drug-intel", label: "Drug Dashboard" },
        { href: "/drug-intel/drugs", label: "Drug Master Database" },
        { href: "/drug-intel/drugs?country=US&status=Approved", label: "USA Drug Approvals" },
        { href: "/drug-intel/drugs?region=Europe&status=Approved", label: "Europe Drug Approvals" },
        { href: "/drug-intel/drugs?country=JP", label: "Japan Drug Approvals" },
        { href: "/drug-intel/drugs?oncology=true", label: "Oncology Medicines" },
        { href: "/drug-intel/drugs?rare=true", label: "Rare Disease Medicines" },
        { href: "/drug-intel/drugs?orphan=true", label: "Orphan Drugs" },
        { href: "/drug-intel/drugs?preset=recent&sort=recent", label: "Recently Approved" },
        { href: "/drug-intel/compare", label: "Drug Comparison" },
        { href: "/drug-intel/mapping", label: "Doctor–Drug Mapping" },
        { href: "/drug-intel/requests", label: "NPP Medicine Requests" },
        { href: "/drug-intel/verification", label: "Regulatory Verification" },
        { href: "/drug-intel/import", label: "Data Import & Sync" },
      ],
    },
    { href: "/templates", label: "Email Templates", icon: FileText },
    { href: "/calendar", label: "Calendar", icon: CalendarDays },
    { href: "/birthdays", label: "Birthdays", icon: Cake },
    { href: "/anniversaries", label: "Work Anniversaries", icon: Briefcase },
    { href: "/feedback", label: "Patient Feedback", icon: MessageSquareHeart },
  );
  if (me.role === "ADMIN") {
    items.push(
      { href: "/google-sheets", label: "Google Sheets", icon: FileSpreadsheet },
      { href: "/users", label: "Users", icon: Users },
      { href: "/audit-logs", label: "Audit Logs", icon: Shield },
    );
  }
  return items;
}

function SubNavWithQuery(props: { items: NavItem[]; onNavigate?: () => void; isActive: (href: string) => boolean }) {
  const params = useSearchParams();
  return <SubNav {...props} search={params.toString()} />;
}

/** Sub-items may carry a query (e.g. /drug-intel/drugs?oncology=true): those match path and query exactly. */
function SubNav({ items, onNavigate, isActive, search }: { items: NavItem[]; onNavigate?: () => void; isActive: (href: string) => boolean; search: string | null }) {
  const pathname = usePathname();
  const childActive = (href: string) => {
    if (!href.startsWith("/drug-intel")) return isActive(href);
    const [path, query = ""] = href.split("?");
    return pathname === path && (search === null ? query === "" : new URLSearchParams(query).toString() === search);
  };
  return (
    <>
      {items.map((c) => (
        <Link
          key={c.href}
          href={c.href}
          onClick={onNavigate}
          className={cn(
            "relative block rounded-lg px-2.5 py-1.5 text-xs transition-colors duration-200",
            childActive(c.href) ? "bg-[rgba(0,118,198,0.18)] font-semibold text-[#0099e6]" : "text-[#6b82a8] hover:bg-[#162848] hover:text-[#f0f4ff]",
          )}
        >
          {childActive(c.href) && <span aria-hidden className="absolute -left-[13px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#0099e6]" />}
          {c.label}
        </Link>
      ))}
    </>
  );
}

const PAGE_TITLES: [string, string][] = [
  ["/dashboard", "Dashboard"], ["/reminders", "Reminders"], ["/scheduler", "Reminder Scheduler"], ["/discovery", "Doctor Discovery"], ["/drug-workspace", "Drug Intelligence · FDA EMA PMDA"], ["/doctors", "Doctors"], ["/npp/categories", "NPP · Categories"],
  ["/npp/groups", "NPP · Groups"], ["/npp/outreach", "NPP · Campaigns"], ["/npp/inbox", "NPP · Replies"], ["/npp/analytics", "NPP · Analytics"],
  ["/npp", "NPP"], ["/rare-diseases", "Rare Diseases"], ["/new-doctors", "New Doctors"], ["/fda", "FDA"], ["/ema", "EMA"], ["/pmda", "PMDA"],
  ["/drug-intel", "International Drug Intelligence"], ["/templates", "Email Templates"], ["/calendar", "Calendar"], ["/birthdays", "Birthdays"],
  ["/anniversaries", "Work Anniversaries"], ["/feedback", "Patient Feedback"], ["/campaigns", "Campaigns"], ["/google-sheets", "Google Sheets"],
  ["/users", "Users"], ["/audit-logs", "Audit Logs"], ["/settings", "Settings"],
];
function pageTitle(pathname: string): string {
  return PAGE_TITLES.find(([p]) => pathname === p || pathname.startsWith(p + "/"))?.[1] ?? "";
}

function initials(name: string): string {
  return name.split(/[\s@.]/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
}

function Sidebar({ onNavigate, collapsed = false, onToggle }: { onNavigate?: () => void; collapsed?: boolean; onToggle?: () => void }) {
  const pathname = usePathname();
  const nav = useNav();
  const { me, signOut } = useAuth();
  const CRM = ["/npp/categories", "/npp/groups", "/npp/outreach", "/npp/inbox", "/npp/analytics"];
  const isActive = (href: string) =>
    pathname === href || (pathname.startsWith(href + "/") && !(href === "/npp" && CRM.some((c) => pathname.startsWith(c))));
  return (
    <nav className="relative flex h-full flex-col overflow-hidden border-r border-[#1e3055] bg-[#0f1e38]" aria-label="Main">

      <div className={cn("relative flex h-[56px] shrink-0 items-center border-b border-[#1e3055]", collapsed ? "justify-center px-2" : "gap-3 px-4")}>
        {collapsed ? (
          <div className="flex h-[36px] w-[36px] shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-[#ffffff] p-[3px] shadow-[0_0_18px_rgba(0,150,230,0.35)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/ikris-icon.png" alt="Ikris Pharma Network" className="h-full w-full object-contain" />
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="flex h-[38px] shrink-0 items-center rounded-[9px] bg-[#ffffff] px-2 py-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/ikris-logo.png" alt="Ikris Pharma Network" className="h-[28px] w-auto object-contain" />
            </div>
            <p className="font-display truncate text-[15px] leading-tight text-[#f0f4ff]">Doctor <span className="text-[#0099e6]">Connect</span></p>
          </div>
        )}
      </div>

      <div className={cn("relative flex-1 space-y-1 overflow-y-auto overflow-x-hidden py-3", collapsed ? "px-[10px]" : "px-3")}>
        {nav.map((item) => {
          const Icon = item.icon ?? Activity;
          const active = isActive(item.href) || (item.href === "/drug-workspace" && (item.children ?? []).some((c) => isActive(c.href)));
          return (
            <div key={item.href}>
              <Link
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group relative flex items-center rounded-[9px] text-[12.5px] font-medium outline-none transition-colors duration-200",
                  "focus-visible:ring-2 focus-visible:ring-[#0099e6]",
                  collapsed ? "h-[38px] w-[38px] justify-center" : "gap-3 px-3 py-2",
                  active
                    ? "bg-[rgba(0,118,198,0.18)] text-[#0099e6]"
                    : "text-[#6b82a8] hover:bg-[#162848] hover:text-[#f0f4ff]",
                )}
              >
                {active && (
                  <span aria-hidden className="absolute left-0 top-1/2 h-[22px] w-[3px] -translate-y-1/2 rounded-r-[3px] bg-[#0099e6]" />
                )}
                <Icon className={cn("h-[17px] w-[17px] shrink-0", active ? "text-[#0099e6]" : "text-[#6b82a8] group-hover:text-[#f0f4ff]")} />
                {collapsed ? (
                  <span className="pointer-events-none absolute left-full z-50 ml-3 whitespace-nowrap rounded-lg border border-[#253a60] bg-[#0f1e38] px-2.5 py-1.5 text-xs font-medium text-[#f0f4ff] opacity-0 shadow-pop transition-[opacity,transform] duration-150 group-hover:translate-x-0.5 group-hover:opacity-100 group-focus-visible:opacity-100">
                    {item.label}
                  </span>
                ) : (
                  <span className="truncate">{item.label}</span>
                )}
              </Link>
              {!collapsed && item.children && item.children.length > 0 && (active || item.children.some((c) => isActive(c.href))) && (
                <div className="ml-[22px] mt-1 space-y-0.5 border-l border-[#1e3055] pl-3 animate-fade-in">
                  <React.Suspense fallback={<SubNav items={item.children} onNavigate={onNavigate} isActive={isActive} search={null} />}>
                    <SubNavWithQuery items={item.children} onNavigate={onNavigate} isActive={isActive} />
                  </React.Suspense>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* profile */}
      {me && (
        <div className={cn("relative shrink-0 border-t border-[#1e3055] p-3", collapsed && "flex flex-col items-center gap-2")}>
          {onToggle && (
            <button onClick={onToggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className={cn("flex items-center gap-2 rounded-lg p-1.5 text-[11px] font-medium text-[#6b82a8] transition-colors hover:bg-[#162848] hover:text-[#f0f4ff]", !collapsed && "mb-2 w-full px-2.5")}>
              {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Collapse menu</>}
            </button>
          )}
          <div className={cn("flex items-center rounded-xl", collapsed ? "justify-center" : "gap-3 bg-[#162848] px-2.5 py-2 ring-1 ring-inset ring-[#1e3055]")}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#0076c6] to-[#00c2ff] text-[11px] font-bold text-white ring-2 ring-[#0f1e38]" title={me.name || me.email}>
              {initials(me.name || me.email)}
            </span>
            {!collapsed && (
              <>
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate text-xs font-semibold text-white">{me.name || me.email}</span>
                  <span className="block truncate text-[10.5px] text-[#6b82a8]">{DEPARTMENT_LABEL[me.role]}</span>
                </span>
                <button onClick={() => signOut()} aria-label="Sign out" title="Sign out"
                  className="rounded-lg p-1.5 text-[#6b82a8] transition-colors hover:bg-[#162848] hover:text-[#f0f4ff]">
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </nav>
  );
}

/** Bell with counts from the Reminders data (same data as the Reminders page). */
function NotificationCenter() {
  const { data } = useQuery({ queryKey: ["reminders"], queryFn: () => api.get<RemindersData>("/reminders"), staleTime: 5 * 60_000 });
  const f = data?.follow_ups ?? [];
  const overdue = f.filter((x) => x.bucket === "overdue").length;
  const soon = f.filter((x) => x.bucket === "today" || x.bucket === "week").length;
  const failed = f.filter((x) => x.failed?.length).length;
  const dates = data?.important_dates.length ?? 0;
  const mols = data ? data.new_molecules.filter((m) => (daysAgo(data.today, m.approval_date) ?? 999) <= 90).length : 0;
  const items = [
    { n: overdue, label: "Follow-up emails overdue", icon: AlertTriangle, tone: "text-red-600 bg-red-50", href: "/reminders" },
    { n: soon, label: "Follow-ups due in 7 days", icon: CalendarDays, tone: "text-glow-700 bg-glow-50", href: "/reminders" },
    { n: failed, label: "Doctors with a failed email", icon: AlertTriangle, tone: "text-red-600 bg-red-50", href: "/reminders" },
    { n: dates, label: "Birthdays & anniversaries this week", icon: Cake, tone: "text-ink bg-violet-50", href: "/calendar" },
    { n: mols, label: "New FDA molecules (90 days)", icon: Sparkles, tone: "text-sage-700 bg-sage-50", href: "/fda?tab=drugs" },
  ].filter((i) => i.n > 0);
  const alerts = overdue + failed + dates + mols + soon;
  return (
    <Dropdown.Root>
      <Dropdown.Trigger aria-label={`Notifications${alerts ? ` (${alerts})` : ""}`}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-transparent text-ink-soft transition-[transform,box-shadow,color] duration-250 hover:-translate-y-px hover:text-ink hover:shadow-card focus:outline-none focus-visible:ring-2 focus-visible:ring-glow-400">
        <Bell className="h-4 w-4" />
        {items.length > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#f5a623] px-1 text-[9.5px] font-bold text-[#0a1628] shadow-[0_0_0_2px_#0f1e38]">
            {items.length}
          </span>
        )}
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={8}
          className="z-50 w-80 origin-top-right animate-pop-in rounded-xl border border-[#253a60] bg-[#0f1e38] p-1.5 shadow-pop">
          <div className="flex items-center justify-between px-3 py-2">
            <p className="text-sm font-semibold text-ink">Notifications</p>
            {data && <span className="text-[11px] text-ink-soft">From Reminders</span>}
          </div>
          <Dropdown.Separator className="mx-2 mb-1 h-px bg-line" />
          {!data ? (
            <p className="px-3 py-4 text-xs text-ink-soft">Loading…</p>
          ) : items.length === 0 ? (
            <p className="px-3 py-4 text-xs text-ink-soft">You&apos;re all caught up.</p>
          ) : (
            items.map((i) => (
              <Dropdown.Item key={i.label} asChild>
                <Link href={i.href} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-ink outline-none transition-colors hover:bg-cream/60 focus:bg-cream/60">
                  <span className={cn("rounded-lg p-1.5", i.tone)}><i.icon className="h-3.5 w-3.5" /></span>
                  <span className="flex-1 text-[13px]">{i.label}</span>
                  <span className="text-sm font-bold tabular-nums">{number(i.n)}</span>
                </Link>
              </Dropdown.Item>
            ))
          )}
          <Dropdown.Separator className="mx-2 my-1 h-px bg-line" />
          <Dropdown.Item asChild>
            <Link href="/reminders" className="block rounded-xl px-3 py-2 text-xs font-semibold text-sage-700 outline-none hover:bg-sage-50 focus:bg-sage-50">
              Open Reminders →
            </Link>
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

type LastSync = { status: string; started_at: string; finished_at: string | null } | null;
type SyncSummary = { status: string; new: number; updated: number; errors: number };

/** "Sync Google Sheets", available to every signed-in user. */
function SheetSyncButton() {
  const qc = useQueryClient();
  const last = useQuery({ queryKey: ["last-sync"], queryFn: () => api.get<LastSync>("/google-sheets/last-sync"), staleTime: 60_000 });
  const sync = useMutation({
    mutationFn: () => api.post<SyncSummary>("/google-sheets/sync"),
    onMutate: () => toast.info("Syncing Google Sheets… this can take up to a minute."),
    onSuccess: (r) => {
      qc.invalidateQueries();
      const msg = `${r.new} new, ${r.updated} updated`;
      if (r.status === "success") toast.success(`Google Sheets synced (${msg})`);
      else if (r.status === "partial") toast.warning(`Synced with some errors (${msg}, ${r.errors} errors)`);
      else toast.error("Sync failed. Ask an admin to check Google Sheets.");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Sync failed"),
  });
  const when = last.data?.finished_at || last.data?.started_at;
  return (
    <Button size="sm" variant="outline" onClick={() => sync.mutate()} disabled={sync.isPending}
      title={when ? `Last synced ${formatDateTime(when)}` : "Refresh data from Google Sheets"}>
      {sync.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
      <span className="hidden sm:inline">{sync.isPending ? "Syncing…" : "Sync Google Sheets"}</span>
    </Button>
  );
}

function GlobalSearch() {
  const searchRef = React.useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [q, setQ] = React.useState("");
  const [debounced, setDebounced] = React.useState("");
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, isFetching } = useQuery({
    queryKey: ["global-search", debounced],
    queryFn: () => api.get<Paged<DoctorRow>>("/doctors", { q: debounced, page_size: 8 }),
    enabled: debounced.length >= 2,
  });
  const groups = React.useMemo(() => {
    const g: Record<string, DoctorRow[]> = {};
    (data?.items ?? []).forEach((d) => {
      const key = DEPARTMENT_LABEL[d.department];
      (g[key] ||= []).push(d);
    });
    return g;
  }, [data]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setOpen(false);
    router.push(`/doctors?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <form onSubmit={submit} className="relative w-full max-w-lg">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" />
      <input
        ref={searchRef}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Search doctors, hospitals, cities, email, phone, specialty…"
        className="h-9 w-full rounded-lg border border-line bg-[#162848] pl-10 pr-16 text-[12.5px] text-ink transition-[border-color,box-shadow,background-color] duration-250 placeholder:text-ink-soft focus:border-[#0099e6] focus:outline-none"
      />
      <MicButton target={searchRef} size="xs" className="absolute right-1.5 top-1/2 -translate-y-1/2" />
      {open && debounced.length >= 2 && (
        <div className="absolute left-0 right-0 top-12 z-50 animate-pop-in overflow-hidden rounded-xl border border-[#253a60] bg-[#0f1e38] shadow-pop">
          {isFetching && !data ? (
            <p className="px-4 py-3 text-xs text-ink-soft">Searching…</p>
          ) : data && data.items.length === 0 ? (
            <p className="px-4 py-3 text-xs text-ink-soft">No doctors match “{debounced}”.</p>
          ) : (
            <>
              {Object.entries(groups).map(([group, rows]) => (
                <div key={group}>
                  <p className="bg-slate-50 px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-soft">{group}</p>
                  {rows.map((d) => (
                    <button
                      type="button"
                      key={d.id}
                      onMouseDown={() => router.push(`/doctors/${d.id}`)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-2 text-left transition-colors hover:bg-sage-50"
                    >
                      <span>
                        <span className="block text-sm font-medium text-ink">{d.doctor_name}</span>
                        <span className="block text-xs text-ink-soft">
                          {[d.sub_department || d.specialty, d.institute, d.city].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              ))}
              <button type="submit" className="w-full border-t border-line px-4 py-2 text-left text-xs font-medium text-brand-700 hover:bg-brand-50">
                See all {data?.total ?? ""} results →
              </button>
            </>
          )}
        </div>
      )}
    </form>
  );
}

function UserMenu() {
  const { me, signOut } = useAuth();
  if (!me) return null;
  return (
    <Dropdown.Root>
      <Dropdown.Trigger className="flex items-center gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-cream/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-glow-400">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#0076c6] to-[#00c2ff] text-[11px] font-bold text-white ring-2 ring-[#0f1e38]">{initials(me.name || me.email)}</span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block text-xs font-medium text-ink">{me.name || me.email}</span>
          <span className="block text-[10px] text-ink-soft">{DEPARTMENT_LABEL[me.role]}</span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-ink-soft" />
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={6} className="z-50 w-60 origin-top-right animate-pop-in rounded-xl border border-[#253a60] bg-[#0f1e38] p-1.5 shadow-pop">
          <div className="px-3 py-2">
            <p className="truncate text-xs font-medium text-ink">{me.email}</p>
            <Badge tone={me.role === "ADMIN" ? "brand" : departmentTone(me.role)} className="mt-1">
              {DEPARTMENT_LABEL[me.role]}
            </Badge>
          </div>
          <Dropdown.Separator className="my-1 h-px bg-line" />
          <Dropdown.Item
            onSelect={() => signOut()}
            className="flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm text-ink outline-none transition-colors hover:bg-cream/60 focus:bg-cream/60"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { me, session, loading, accessError, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(true);
  React.useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem("ikris.sidebar") !== "open");
    } catch {
      /* storage unavailable */
    }
  }, []);
  const toggle = React.useCallback(() => {
    setCollapsed((c) => {
      try {
        window.localStorage.setItem("ikris.sidebar", c ? "open" : "collapsed");
      } catch {
        /* storage unavailable */
      }
      return !c;
    });
  }, []);

  React.useEffect(() => {
    if (!loading && !session) router.replace("/login");
  }, [loading, session, router]);

  if (loading || (!session && !accessError)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-soft">
        <div className="flex items-center gap-3">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#253a60] border-t-[#0099e6]" />
          Loading IKRIS Doctor Connect…
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-6">
        <div className="max-w-md rounded-card border border-line bg-white p-8 text-center shadow-lift">
          <Shield className="mx-auto h-8 w-8 text-brand-700" />
          <h1 className="mt-3 text-base font-semibold text-ink">Access not available</h1>
          <p className="mt-2 text-sm text-ink-soft">
            {accessError || "Your account does not have access yet."} Ask an administrator to assign your role (Admin, NPP or Rare Diseases).
          </p>
          <Button className="mt-5" variant="outline" onClick={() => signOut()}>
            Sign out
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-canvas" style={{ ["--sidebar-w" as string]: collapsed ? "58px" : "256px" }}>
      <div className="ambient" aria-hidden />
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[var(--sidebar-w)] transition-[width] duration-350 ease-smooth lg:block">
        <Sidebar collapsed={collapsed} onToggle={toggle} />
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 animate-fade-in bg-black/65 backdrop-blur-[5px]" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[272px] max-w-[85vw] animate-[drawer-in_300ms_cubic-bezier(0.22,1,0.36,1)] shadow-pop">
            <button className="absolute right-3 top-4 z-10 rounded-lg p-1 text-[#6b82a8] hover:bg-[#162848] hover:text-white" onClick={() => setMobileOpen(false)} aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}
      <div className="relative z-10 transition-[padding] duration-350 ease-smooth lg:pl-[var(--sidebar-w)]">
        <header className="sticky top-0 z-20 flex h-[56px] items-center gap-3 border-b border-[#1e3055] bg-[#0f1e38] px-4 lg:px-6">
          <button className="rounded-xl p-2 text-ink-muted transition-colors hover:bg-cream hover:text-ink lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <div className="hidden shrink-0 items-center gap-3 xl:flex">
            <span className="font-display text-[17px] leading-none text-[#f0f4ff]">Ikris <span className="text-[#0099e6]">Doctor</span> Connect</span>
            <span aria-hidden className="h-[18px] w-px bg-[#1e3055]" />
            <span className="max-w-[220px] truncate text-[12px] font-medium text-[#6b82a8]">{pageTitle(pathname)}</span>
          </div>
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-2">
            <NotificationCenter />
            <SheetSyncButton />
            <UserMenu />
          </div>
        </header>
        <main key={pathname} className="mx-auto max-w-[1480px] animate-rise px-4 py-5 lg:px-5">{children}</main>
      </div>
    </div>
  );
}

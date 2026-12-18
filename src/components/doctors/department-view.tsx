"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/components/auth-provider";
import { AddDoctorButton } from "@/components/doctors/add-doctor";
import { DoctorDirectory } from "@/components/doctors/doctor-directory";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import type { Department, Facets } from "@/lib/types";
import { cn, DEPARTMENT_LABEL, slugify } from "@/lib/utils";
import { CategoryCards } from "@/components/npp/shared";
import { BarChart3, Inbox, LayoutGrid, Send, Users } from "lucide-react";

const BASE: Record<Department, string> = { NPP: "/npp", RARE_DISEASES: "/rare-diseases" };

export function DepartmentView({ department, subSlug }: { department: Department; subSlug?: string }) {
  const { me } = useAuth();
  const { data: facets, isLoading } = useQuery({ queryKey: ["facets"], queryFn: () => api.get<Facets>("/doctors/facets") });
  const subs = (facets?.sub_departments ?? []).filter((s) => s.department === department);
  const total = subs.reduce((n, s) => n + s.count, 0);
  const errorCounts = (facets?.sheet_errors ?? []).filter((s) => s.department === department);
  const errorTotal = errorCounts.reduce((n, e) => n + e.count, 0);
  const current = subSlug ? subs.find((s) => slugify(s.value) === subSlug) : undefined;

  if (me && !me.departments.includes(department)) {
    return (
      <Card>
        <EmptyState title="No access" description={`Your role does not include ${DEPARTMENT_LABEL[department]}.`} />
      </Card>
    );
  }

  const title = current ? current.value : DEPARTMENT_LABEL[department] + (department === "NPP" ? " — Named Patient Programme" : "");
  return (
    <div>
      <PageHeader
        breadcrumb={current ? <Link href={BASE[department]} className="hover:underline">{DEPARTMENT_LABEL[department]}</Link> : undefined}
        title={title}
        description={
          department === "NPP"
            ? "Oncology and Hematology doctors under the Named Patient Programme."
            : "Rare Disease doctors across every specialty tab discovered in the sheets."
        }
        actions={<AddDoctorButton department={department} subDepartment={current?.value} />}
      />
      <div className="mb-5 flex gap-3 overflow-x-auto pb-1">
        {isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <>
            <Link href={BASE[department]}
              className={cn("min-w-[150px] rounded-lg border bg-white px-4 py-3 shadow-card", !subSlug ? "border-brand-300 ring-2 ring-brand-100" : "border-line hover:border-brand-200")}>
              <p className="text-xs text-ink-soft">All</p>
              <p className="text-lg font-semibold tabular-nums text-ink">{total.toLocaleString("en-IN")}</p>
            </Link>
            {subs.map((s) => (
              <Link key={s.value} href={`${BASE[department]}/${slugify(s.value)}`}
                className={cn("min-w-[150px] rounded-lg border bg-white px-4 py-3 shadow-card", subSlug === slugify(s.value) ? "border-brand-300 ring-2 ring-brand-100" : "border-line hover:border-brand-200")}>
                <p className="truncate text-xs text-ink-soft">{s.value}</p>
                <p className="text-lg font-semibold tabular-nums text-ink">{s.count.toLocaleString("en-IN")}</p>
              </Link>
            ))}
          </>
        )}
      </div>
      {department === "NPP" && !subSlug && (
        <div className="mb-5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-2 text-sm font-bold text-ink">Doctor categories</h2>
            {[
              ["/npp/categories", "Category board", LayoutGrid],
              ["/npp/groups", "Groups", Users],
              ["/npp/outreach", "Campaigns", Send],
              ["/npp/inbox", "Replies inbox", Inbox],
              ["/npp/analytics", "Category analytics", BarChart3],
            ].map(([href, label, Icon]) => {
              const I = Icon as React.ComponentType<{ className?: string }>;
              return (
                <Link key={href as string} href={href as string}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-muted shadow-[0_1px_2px_rgba(41,37,31,0.05)] transition-all hover:-translate-y-px hover:border-sage-300 hover:text-sage-800 hover:shadow-card">
                  <I className="h-3.5 w-3.5" /> {label as string}
                </Link>
              );
            })}
          </div>
          <CategoryCards hrefFor={(k) => `/npp?category=${k === "UNASSIGNED" ? "none" : k}`} />
        </div>
      )}
      {department === "RARE_DISEASES" && !subSlug && errorCounts.length > 0 && (
        <div className="mb-5">
          <h2 className="mb-2 text-sm font-bold text-ink">Error column (from the sheet)</h2>
          <div className="flex flex-wrap gap-3">
            {errorCounts.map((e) => (
              <a key={e.value} href={`${BASE[department]}?sheet_error=${encodeURIComponent(e.value)}`}
                className={cn("min-w-[170px] rounded-lg border bg-white px-4 py-3 shadow-card transition-colors hover:border-brand-200",
                  /\binvalid\b/i.test(e.value) ? "border-red-200" : /\bvalid\b/i.test(e.value) ? "border-sage-200" : "border-line")}>
                <p className={cn("text-xs font-semibold", /\binvalid\b/i.test(e.value) ? "text-red-700" : /\bvalid\b/i.test(e.value) ? "text-sage-700" : "text-ink-soft")}>{e.value}</p>
                <p className="text-lg font-semibold tabular-nums text-ink">{e.count.toLocaleString("en-IN")}</p>
                <p className="text-[11px] text-ink-soft">{errorTotal ? Math.round((100 * e.count) / errorTotal) : 0}% · click to see the list</p>
              </a>
            ))}
          </div>
        </div>
      )}
      {subSlug && !isLoading && !current ? (
        <Card>
          <EmptyState title={`No ${subSlug.replace(/-/g, " ")} doctors found.`} description="Try changing your filters or search criteria." />
        </Card>
      ) : (
        <DoctorDirectory
          key={current?.value ?? "all"}
          fixed={{ department, ...(current ? { sub_department: current.value } : {}) }}
          emptyLabel={`${current?.value ?? DEPARTMENT_LABEL[department]} doctors`}
        />
      )}
    </div>
  );
}

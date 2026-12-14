"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Inbox, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCountUp, useTilt } from "@/lib/motion";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-xl bg-gradient-to-r from-[#13213a] via-[#1a2b47] to-[#13213a]", className)} />;
}

export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
}: {
  title: string;
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 rounded-2xl bg-[#162848] p-3 ring-1 ring-[#1e3055]">
        <Icon className="h-5 w-5 text-ink-soft" />
      </div>
      <p className="text-sm font-medium text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs text-ink-soft">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div className="rounded-xl border border-[rgba(232,69,69,0.3)] bg-[rgba(232,69,69,0.1)] px-4 py-3 text-sm text-[#f07f7f]">
      <span className="font-medium">Could not load data.</span> {message}
      {onRetry && (
        <button className="ml-2 font-medium underline" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumb?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {breadcrumb && <div className="mb-1 text-xs text-ink-soft">{breadcrumb}</div>}
        <h1 className="font-display text-[28px] leading-[1.1] text-ink"><SerifTitle title={title} /></h1>
        {description && <p className="mt-1 text-[11.5px] text-ink-soft">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Reference style: last word of a plain-text title in italic blue ("Drug <em>Intelligence</em>"). */
function SerifTitle({ title }: { title: React.ReactNode }) {
  if (typeof title !== "string") return <>{title}</>;
  const words = title.trim().split(/\s+/);
  if (words.length < 2) return <>{title}</>;
  const last = words.pop();
  return <>{words.join(" ")} <em className="italic text-[#0099e6]">{last}</em></>;
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "brand",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: "brand" | "green" | "amber" | "red" | "violet" | "sky";
}) {
  const ref = useTilt<HTMLDivElement>(4);
  const toneClass = {
    brand: "bg-[rgba(0,153,230,0.14)] text-[#0099e6] ring-[rgba(0,153,230,0.28)]",
    green: "bg-[rgba(0,200,150,0.14)] text-[#00c896] ring-[rgba(0,200,150,0.28)]",
    amber: "bg-[rgba(245,166,35,0.14)] text-[#f5a623] ring-[rgba(245,166,35,0.28)]",
    red: "bg-[rgba(232,69,69,0.14)] text-[#e84545] ring-[rgba(232,69,69,0.28)]",
    violet: "bg-[rgba(124,92,191,0.16)] text-[#a68ddc] ring-[rgba(124,92,191,0.3)]",
    sky: "bg-[rgba(201,168,76,0.14)] text-[#e2c97e] ring-[rgba(201,168,76,0.28)]",
  }[tone];
  const numberClass = { brand: "text-[#0099e6]", green: "text-[#00c896]", amber: "text-[#f5a623]", red: "text-[#e84545]", violet: "text-[#a68ddc]", sky: "text-[#e2c97e]" }[tone];
  return (
    <div ref={ref} className="surface-3d group relative h-full overflow-hidden rounded-card border border-line bg-white p-4 shadow-card">
      <span className="sheen" aria-hidden />
      <div className="relative flex items-start justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-soft">{label}</p>
        {Icon && (
          <span className={cn("rounded-lg p-1.5 ring-1 ring-inset", toneClass)}>
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <p className={cn("font-display relative mt-2 text-[34px] leading-none tabular-nums", numberClass)}>
        <CountUp value={value} />
      </p>
      {hint && <p className="relative mt-2 text-[11px] leading-snug text-ink-soft">{hint}</p>}
    </div>
  );
}

/** Animates plain whole numbers like "1,234"; anything else renders as given. */
function CountUp({ value }: { value: React.ReactNode }) {
  const numeric = typeof value === "string" && /^\d{1,3}(,\d{2,3})*$|^\d+$/.test(value) ? Number(value.replace(/,/g, "")) : null;
  const n = useCountUp(numeric);
  if (numeric === null) return <>{value}</>;
  return <>{(n ?? numeric).toLocaleString("en-IN")}</>;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 animate-fade-in bg-black/65 backdrop-blur-[5px]" />
        <DialogPrimitive.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[14px] border border-[#253a60] bg-[#0f1e38] shadow-pop focus:outline-none data-[state=open]:animate-[dialog-in_220ms_cubic-bezier(0.34,1.56,0.64,1)]",
            wide ? "max-w-2xl" : "max-w-md",
          )}
        >
          <div className="flex items-start justify-between border-b border-line px-5 py-4">
            <div>
              <DialogPrimitive.Title className="font-display text-[20px] leading-tight text-ink">{title}</DialogPrimitive.Title>
              {description && (
                <DialogPrimitive.Description className="mt-1 text-xs text-ink-soft">{description}</DialogPrimitive.Description>
              )}
            </div>
            <DialogPrimitive.Close className="rounded-lg p-1 text-ink-soft transition-colors hover:bg-cream hover:text-ink" aria-label="Close">
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>
          <div className="px-5 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export function Tooltip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="group relative inline-flex">
      {children}
      <span className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#0f1e38] px-2 py-1 text-[11px] text-ink ring-1 ring-[#253a60] opacity-0 shadow-pop transition-[opacity,transform] duration-150 group-hover:-translate-y-0.5 group-hover:opacity-100">
        {label}
      </span>
    </span>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-xs text-ink-soft">
      <span>
        {from.toLocaleString("en-IN")}–{to.toLocaleString("en-IN")} of {total.toLocaleString("en-IN")}
      </span>
      <div className="flex items-center gap-1">
        <button
          className="rounded-md border border-line bg-transparent px-2.5 py-1 text-ink-muted transition-colors hover:border-[#253a60] hover:text-ink disabled:opacity-40"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </button>
        <span className="px-2">
          Page {page} of {pages}
        </span>
        <button
          className="rounded-md border border-line bg-transparent px-2.5 py-1 text-ink-muted transition-colors hover:border-[#253a60] hover:text-ink disabled:opacity-40"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function Th({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        "sticky top-0 z-10 whitespace-nowrap border-b border-line bg-[#111c30] px-3 py-2.5 text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-[#4a607e]",
        className,
      )}
      {...props}
    />
  );
}

export function Td({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("border-b border-line px-3 py-2.5 align-top text-[12.5px] text-ink", className)} {...props} />;
}

export function Switch({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
        checked ? "bg-[#0099e6]" : "bg-[#253a60]",
      )}
    >
      <span className={cn("inline-block h-4 w-4 rounded-full bg-[#f0f4ff] shadow transition-transform duration-250 ease-spring", checked ? "translate-x-4" : "translate-x-0.5")} />
    </button>
  );
}

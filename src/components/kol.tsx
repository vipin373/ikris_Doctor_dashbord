"use client";

import * as React from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Small building blocks in the KOL-platform reference style. */
export function Chip({ on, onClick, children, className }: { on?: boolean; onClick?: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" onClick={onClick}
      className={cn("h-7 whitespace-nowrap rounded-full border px-3 text-[11.5px] font-medium transition-colors",
        on ? "border-[#0099e6] bg-[rgba(0,118,198,0.2)] text-[#3db5f2]" : "border-line bg-transparent text-ink-soft hover:border-[#253a60] hover:text-ink",
        className)}>
      {children}
    </button>
  );
}

export function Section({ title, right, children, className }: { title: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("p-4", className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="section-label">{title}</div>
        {right}
      </div>
      {children}
    </Card>
  );
}


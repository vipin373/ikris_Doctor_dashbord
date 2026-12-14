import * as React from "react";
import { cn } from "@/lib/utils";

type Tone = "neutral" | "brand" | "green" | "amber" | "red" | "violet" | "sky";

const tones: Record<Tone, string> = {
  neutral: "bg-[#162848] text-[#8aa0c4] ring-[#253a60]",
  brand: "bg-[rgba(0,153,230,0.14)] text-[#3db5f2] ring-[rgba(0,153,230,0.3)]",
  green: "bg-[rgba(0,200,150,0.14)] text-[#3ddcb1] ring-[rgba(0,200,150,0.3)]",
  amber: "bg-[rgba(245,166,35,0.14)] text-[#f8c063] ring-[rgba(245,166,35,0.3)]",
  red: "bg-[rgba(232,69,69,0.14)] text-[#f07f7f] ring-[rgba(232,69,69,0.3)]",
  violet: "bg-[rgba(124,92,191,0.16)] text-[#b49ce6] ring-[rgba(124,92,191,0.35)]",
  sky: "bg-[rgba(201,168,76,0.14)] text-[#e2c97e] ring-[rgba(201,168,76,0.3)]",
};

export function Badge({ tone = "neutral", className, ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

export function statusTone(status?: string | null): Tone {
  const s = (status ?? "").toLowerCase();
  if (["sent", "delivered", "read", "opened", "replied", "synced", "success", "review requested", "active"].includes(s)) return "green";
  if (["failed", "error", "disabled"].includes(s)) return "red";
  if (["not sent", "duplicate", "partial", "pending", "running"].includes(s)) return "amber";
  return "neutral";
}

export function departmentTone(dept?: string | null): Tone {
  return dept === "RARE_DISEASES" ? "violet" : "brand";
}

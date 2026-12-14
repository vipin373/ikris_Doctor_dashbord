"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { ListenBar } from "@/components/voice";
import { fromB64url } from "@/lib/kol-template";

/** Public LISTEN page linked from KOL emails / WhatsApp: reads the drug summary aloud in the browser. */
function ListenInner() {
  const sp = useSearchParams();
  const title = (sp.get("n") ?? "Drug update").slice(0, 160);
  let text = "";
  try { text = fromB64url(sp.get("t") ?? "").slice(0, 6000); } catch { text = ""; }
  return (
    <main className="min-h-screen bg-[#0a1628] px-4 py-10 text-[#f0f4ff]">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-[#0076c6] to-[#00c2ff] text-sm font-bold text-white">IK</span>
          <span className="font-display text-[20px]">Ikris <em className="italic text-[#0099e6]">Pharma</em></span>
        </div>
        <h1 className="font-display text-[30px] leading-tight">{title}</h1>
        <p className="mb-5 mt-1 text-[12px] text-[#6b82a8]">Audio summary · press play to listen</p>
        {text ? (
          <>
            <ListenBar text={text} title="Audio summary" />
            <div className="mt-6 whitespace-pre-line rounded-xl border border-[#1e3055] bg-[#111c30] p-5 text-[14px] leading-relaxed text-[#c9d6ee]">{text}</div>
          </>
        ) : (
          <p className="rounded-xl border border-[#1e3055] bg-[#111c30] p-5 text-[14px] text-[#a9bad6]">This link is incomplete. Please open it again from the message.</p>
        )}
        <p className="mt-6 text-[11px] text-[#4a607e]">For registered medical practitioners. Summary of the public regulatory record; refer to the full prescribing information.</p>
      </div>
    </main>
  );
}

export default function ListenPage() {
  return <React.Suspense fallback={null}><ListenInner /></React.Suspense>;
}

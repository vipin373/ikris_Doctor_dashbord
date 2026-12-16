import * as React from "react";

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-[#1e3055] bg-[#0f1e38] p-12 text-white lg:flex">
        <span aria-hidden className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 animate-float rounded-full bg-[#0099e6]/20 blur-3xl" />
        <span aria-hidden className="pointer-events-none absolute -bottom-32 right-0 h-96 w-96 animate-float rounded-full bg-[#00c2ff]/10 blur-3xl [animation-delay:-3s]" />
        <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)", backgroundSize: "28px 28px" }} />
        <div className="relative flex items-center gap-3">
          <div className="rounded-xl bg-[#ffffff] px-3 py-2 shadow-[0_0_22px_rgba(0,150,230,0.35)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/ikris-logo.png" alt="Ikris Pharma Network" className="h-12 w-auto" />
          </div>
        </div>
        <div className="relative max-w-md">
          <h1 className="font-display text-[52px] leading-[1.05]">Ikris Doctor <em className="italic text-[#0099e6]">Connect</em></h1>
          <p className="mt-4 text-base leading-relaxed text-walnut-100">Doctor Relationship &amp; Outreach Management Platform</p>
          <div className="mt-10 grid grid-cols-3 gap-6 border-t border-white/10 pt-6 text-sm text-walnut-100">
            <div><p className="text-lg font-bold text-white">NPP</p><p className="mt-1 text-xs">Oncology &amp; Hematology</p></div>
            <div><p className="text-lg font-bold text-white">Rare Diseases</p><p className="mt-1 text-xs">All specialties</p></div>
            <div><p className="text-lg font-bold text-white">Outreach</p><p className="mt-1 text-xs">Email, WhatsApp, feedback</p></div>
          </div>
        </div>
        <p className="relative text-xs text-walnut-200">India · Bulgaria · Belgium · Hong Kong</p>
      </div>
      <div className="flex items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-sm animate-rise rounded-[14px] border border-[#253a60] bg-[#0f1e38] p-7 shadow-pop">
          <div className="mb-8 lg:hidden">
            <div className="inline-flex rounded-lg bg-[#ffffff] px-2.5 py-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/ikris-logo.png" alt="Ikris Pharma Network" className="h-10 w-auto" />
            </div>
            <p className="mt-3 text-xl font-semibold text-ink">IKRIS Doctor Connect</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

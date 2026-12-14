"use client";

import * as React from "react";
import { Headphones, Mic, MicOff, Pause, Play, Square } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

/* ──────────────────────────── LISTEN (text → speech) ────────────────────────────
 * Reads a message or drug summary aloud with the browser's own voices (no data leaves
 * the browser). Prefers an Indian-English voice when the device has one.            */

function pickVoice(lang: string): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang === lang) ?? voices.find((v) => v.lang.startsWith(lang.split("-")[0])) ?? voices[0];
}

/** Plain text for speaking: strips HTML tags, template markers and URLs. */
export function speakable(text: string): string {
  return text
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/div>/gi, ". ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, v: string) => v.replace(/_/g, " "))
    .replace(/[*_#>`]/g, " ")
    .replace(/\s*\.\s*(\.\s*)+/g, ". ")
    .replace(/\s+/g, " ")
    .trim();
}

export function ListenBar({ text, title = "Audio summary", className, lang = "en-IN" }: {
  text: string; title?: string; className?: string; lang?: "en-IN" | "hi-IN" | "en-US";
}) {
  const [state, setState] = React.useState<"idle" | "playing" | "paused">("idle");
  const [progress, setProgress] = React.useState(0);
  const [elapsed, setElapsed] = React.useState(0);
  const [supported, setSupported] = React.useState(true);
  const started = React.useRef(0);
  const clean = React.useMemo(() => speakable(text), [text]);

  React.useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) setSupported(false);
    return () => { if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel(); };
  }, []);
  // A new text stops the old reading.
  React.useEffect(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    setState("idle"); setProgress(0); setElapsed(0);
  }, [clean]);
  React.useEffect(() => {
    if (state !== "playing") return;
    const t = setInterval(() => setElapsed((Date.now() - started.current) / 1000), 250);
    return () => clearInterval(t);
  }, [state]);

  const play = () => {
    if (!supported || !clean) return;
    const synth = window.speechSynthesis;
    if (state === "paused") { synth.resume(); started.current = Date.now() - elapsed * 1000; setState("playing"); return; }
    if (state === "playing") { synth.pause(); setState("paused"); return; }
    synth.cancel();
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = lang;
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.rate = 0.98;
    u.onboundary = (e) => setProgress(Math.min(100, (100 * e.charIndex) / clean.length));
    u.onend = () => { setState("idle"); setProgress(100); setTimeout(() => setProgress(0), 600); };
    u.onerror = () => setState("idle");
    started.current = Date.now();
    setElapsed(0);
    setProgress(0);
    synth.speak(u);
    setState("playing");
  };
  const stop = () => { window.speechSynthesis.cancel(); setState("idle"); setProgress(0); setElapsed(0); };
  const mins = Math.floor(elapsed / 60);
  const secs = Math.floor(elapsed % 60).toString().padStart(2, "0");
  const est = Math.max(3, Math.round(clean.split(/\s+/).length / 2.6));

  if (!supported) return null;
  return (
    <div className={cn("rounded-[9px] border border-[rgba(0,200,150,0.25)] bg-[rgba(0,200,150,0.06)] p-2", className)}>
      <div className="flex items-center gap-2">
        <button type="button" onClick={play} disabled={!clean} aria-label={state === "playing" ? "Pause" : "Listen"}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0076c6] text-white transition-colors hover:bg-[#0099e6] disabled:opacity-40">
          {state === "playing" ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#3ddcb1]">
              <Headphones className="h-3 w-3" /> Listen · {title}
              {state === "playing" && (
                <span aria-hidden className="ml-1 inline-flex h-2.5 items-end gap-[2px]">
                  {[0, 1, 2].map((i) => <span key={i} className="w-[2px] origin-bottom animate-eq rounded bg-[#3ddcb1]" style={{ height: "100%", animationDelay: `${i * 150}ms` }} />)}
                </span>
              )}
            </span>
            <span className="text-[10px] tabular-nums text-[#6b82a8]">{state === "idle" && !elapsed ? `~${est}s` : `${mins}:${secs}`}</span>
          </div>
          <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded bg-[#253a60]">
            <div className="h-full rounded bg-gradient-to-r from-[#0076c6] to-[#00c2ff] transition-[width] duration-200" style={{ width: `${progress}%` }} />
          </div>
        </div>
        {state !== "idle" && (
          <button type="button" onClick={stop} aria-label="Stop" className="rounded p-1 text-[#6b82a8] hover:text-[#f0f4ff]"><Square className="h-3 w-3" /></button>
        )}
      </div>
    </div>
  );
}

/* ──────────────────────────── VOICE TYPING (speech → text) ──────────────────────────── */

interface Recognition {
  lang: string; continuous: boolean; interimResults: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
}
function recognitionCtor(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Puts text into a React-controlled input/textarea so its onChange runs. */
export function insertText(el: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const before = el.value.slice(0, start);
  const sep = before && !/\s$/.test(before) ? " " : "";
  const next = before + sep + text + el.value.slice(end);
  setter?.call(el, next);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  const pos = (before + sep + text).length;
  try { el.setSelectionRange(pos, pos); } catch { /* not all inputs support selection */ }
}

/** Microphone button: speak and the words are typed into the target field (English or Hindi). */
export function MicButton({ target, className, size = "sm" }: {
  target: React.RefObject<HTMLInputElement | HTMLTextAreaElement>; className?: string; size?: "sm" | "xs";
}) {
  const [listening, setListening] = React.useState(false);
  const [lang, setLang] = React.useState<"en-IN" | "hi-IN">("en-IN");
  const rec = React.useRef<Recognition | null>(null);
  React.useEffect(() => {
    try { const v = window.localStorage.getItem("ikris.voiceLang"); if (v === "hi-IN" || v === "en-IN") setLang(v); } catch { /* storage unavailable */ }
    return () => rec.current?.abort();
  }, []);

  const toggle = () => {
    if (listening) { rec.current?.stop(); return; }
    const Ctor = recognitionCtor();
    if (!Ctor) { toast.error("Voice typing works in Chrome or Edge. This browser does not support it."); return; }
    const r = new Ctor();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      let said = "";
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) said += e.results[i][0].transcript;
      if (said.trim() && target.current) insertText(target.current, said.trim());
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") toast.error("Allow microphone access in the browser to use voice typing.");
      else if (e.error !== "no-speech" && e.error !== "aborted") toast.error(`Voice typing stopped (${e.error}).`);
    };
    r.onend = () => setListening(false);
    rec.current = r;
    try { r.start(); setListening(true); target.current?.focus(); } catch { setListening(false); }
  };
  const switchLang = (e: React.MouseEvent) => {
    e.preventDefault();
    const next = lang === "en-IN" ? "hi-IN" : "en-IN";
    setLang(next);
    try { window.localStorage.setItem("ikris.voiceLang", next); } catch { /* storage unavailable */ }
  };

  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      <button type="button" onClick={toggle} aria-pressed={listening}
        title={listening ? "Stop voice typing" : `Voice typing (${lang === "en-IN" ? "English" : "Hindi"})`}
        className={cn("relative flex items-center justify-center rounded-md border transition-colors",
          size === "xs" ? "h-6 w-6" : "h-7 w-7",
          listening ? "border-[rgba(232,69,69,0.5)] bg-[rgba(232,69,69,0.15)] text-[#f07f7f]" : "border-[#253a60] bg-[#0f1e38] text-[#6b82a8] hover:text-[#0099e6]")}>
        {listening && <span aria-hidden className="absolute inset-0 animate-ping rounded-md bg-[rgba(232,69,69,0.25)]" />}
        {listening ? <MicOff className="relative h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
      </button>
      <button type="button" onClick={switchLang} title="Voice language: click to switch English / Hindi"
        className="rounded px-1 text-[9.5px] font-semibold text-[#4a607e] hover:text-[#0099e6]">{lang === "en-IN" ? "EN" : "हि"}</button>
    </span>
  );
}

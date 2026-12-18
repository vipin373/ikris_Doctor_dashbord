/**
 * Auto KOL message in the "Lytgobi brief" format (email, WhatsApp and LISTEN script),
 * filled only from the drug's regulatory record. Sections with no data are left out.
 */
import type { FdaDrug } from "@/lib/fda";

export type RegCode = "FDA" | "EMA" | "PMDA";

export interface DrugGroup {
  key: string;
  primary: FdaDrug;
  records: FdaDrug[]; // one per regulator, primary first
}

export interface KolOptions {
  disclaimer: string;
  guideline: string; // optional extra section, e.g. an NCCN note typed by the user
  origin: string; // app origin for the LISTEN link
  signature: string;
}

const REG_TEXT: Record<RegCode, string> = { FDA: "USFDA approved", EMA: "EMA authorised", PMDA: "PMDA (Japan) approved" };

/** Same molecule across FDA / EMA / PMDA: "Pembrolizumab (genetical recombination)" = "PEMBROLIZUMAB". */
export function groupKey(d: FdaDrug): string {
  return (d.generic_name || d.active_ingredient || d.drug_name || d.id).toLowerCase()
    .replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
}

export function cap(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
function titleCase(s: string | null | undefined): string {
  if (!s) return "";
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

export function genericOf(d: FdaDrug): string {
  return (d.generic_name || d.active_ingredient || d.drug_name || "").toLowerCase();
}
export function brandOf(d: FdaDrug): string | null {
  const b = d.brand_name?.trim();
  if (!b || b.toLowerCase() === genericOf(d)) return null;
  return b.toUpperCase();
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** '2026-09-23' -> '23 September 2026'. */
export function longDate(iso: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return null;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

export function approvals(g: DrugGroup): { reg: RegCode; year: string | null; text: string }[] {
  return g.records.map((r) => {
    const reg = (r.regulator ?? "FDA") as RegCode;
    const year = r.approval_date ? r.approval_date.slice(0, 4) : null;
    const full = longDate(r.approval_date);
    return { reg, year, text: `${REG_TEXT[reg]}${full ? ` on ${full}` : year ? ` in ${year}` : ""}` };
  });
}

/** Company as recorded ('Elevar Therapeutics, Inc.'); only an all-capitals name is put in title case. */
function companyText(c: string): string {
  return c === c.toUpperCase() ? titleCase(c) : c;
}

function strengthForm(d: FdaDrug): string {
  return [d.strength, d.dosage_form ? d.dosage_form.toLowerCase() : null].filter(Boolean).join(" ");
}

export function dosageText(d: FdaDrug): string | null {
  const parts = [d.dosage_form && titleCase(d.dosage_form), d.route && `route: ${d.route.toLowerCase()}`, d.strength && `strength: ${d.strength}`].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function mechanismText(d: FdaDrug): string | null {
  const cls = (d.pharm_class ?? []).map((c) => c.replace(/\s*\[[A-Za-z]+\]\s*$/, "").trim()).filter(Boolean);
  return cls.length ? [...new Set(cls)].join("; ") : null;
}

/** Label indication, verbatim, minus cross-references like "[see Dosage and Administration (2.1)]". */
function cleanIndication(t: string): string {
  return t.replace(/\s*\[see [^\]]*\]/gi, "").replace(/\(\s*\d+(\.\d+)*\s*\)/g, "").replace(/\s+([.,;])/g, "$1").replace(/\s+/g, " ").trim();
}
function indicationOf(g: DrugGroup): string | null {
  const t = g.records.map((r) => r.indication?.trim()).find(Boolean);
  return t ? cleanIndication(t) : null;
}
/** First sentence of the indication (max ~300 chars) for the short LISTEN link. */
function shortIndication(g: DrugGroup): string | null {
  const t = indicationOf(g);
  if (!t) return null;
  const first = t.split(/(?<=\.)\s+(?=[A-Z])/)[0];
  return first.length > 300 ? first.slice(0, 297).replace(/\s+\S*$/, "") + "…" : first;
}
function companyOf(g: DrugGroup): string | null {
  return g.records.map((r) => r.manufacturer?.trim()).find(Boolean) ?? null;
}
export function readUrl(g: DrugGroup): string | null {
  for (const r of g.records) {
    const u = r.label_url || r.drugs_at_fda_url || r.fda_source_url;
    if (u) return u;
  }
  return null;
}

const PI_LABEL: Record<RegCode, string> = {
  FDA: "Read the full prescribing information (USFDA)",
  EMA: "Read the product information (EMA)",
  PMDA: "See the PMDA approval record (Japan)",
};

/** One link per regulator: FDA DailyMed label, EMA EPAR product information, PMDA page. */
export function prescribingLinks(g: DrugGroup): { reg: RegCode; url: string; label: string }[] {
  const seen = new Set<RegCode>();
  const out: { reg: RegCode; url: string; label: string }[] = [];
  for (const r of g.records) {
    const reg = (r.regulator ?? "FDA") as RegCode;
    const url = r.label_url || r.drugs_at_fda_url || r.fda_source_url;
    if (!url || seen.has(reg) || !/^https:\/\//.test(url)) continue;
    seen.add(reg);
    out.push({ reg, url, label: PI_LABEL[reg] });
  }
  return out;
}

function b64url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromB64url(s: string): string {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function displayName(g: DrugGroup): string {
  const d = g.primary;
  const brand = brandOf(d);
  const generic = genericOf(d);
  return brand ? `${brand}® (${generic})` : cap(generic);
}

export function listenScript(g: DrugGroup, o: Pick<KolOptions, "guideline" | "disclaimer">, short = false): string {
  const d = g.primary;
  const brand = brandOf(d);
  const generic = genericOf(d);
  const sf = strengthForm(d);
  const company = companyOf(g);
  const appr = approvals(g).map((a) => a.text.replace("USFDA approved", "approved by USFDA").replace("EMA authorised", "authorised by EMA").replace("PMDA (Japan) approved", "approved by PMDA in Japan"));
  const ind = short ? shortIndication(g) : indicationOf(g);
  const mech = mechanismText(d);
  if (short) o = { guideline: "", disclaimer: "" };
  const parts = [
    `${brand ? `${brand} is ${generic}` : cap(generic)}${sf ? ` ${sf}` : ""}${company ? ` from ${companyText(company)}` : ""}${appr.length ? ` and was ${appr.join(" and ")}` : ""}.`,
    ind ? ind.replace(/\s+/g, " ") : "",
    dosageText(d) ? `It is available as ${dosageText(d)!.replace(/ · /g, ", ")}.` : "",
    mech ? `${brand ?? cap(generic)} belongs to the class: ${mech}.` : "",
    o.guideline.trim() ? o.guideline.trim() : "",
    o.disclaimer.trim() ? `Disclaimer: ${o.disclaimer.trim()}` : "",
  ];
  return parts.filter(Boolean).join("\n\n");
}

export function listenUrl(g: DrugGroup, o: KolOptions, short = false): string {
  const q = new URLSearchParams({ n: displayName(g), t: b64url(listenScript(g, o, short)) });
  return `${o.origin}/listen?${q.toString()}`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const MARK = "background:#fff2a8;padding:0 3px;font-weight:700";

export function emailSubject(g: DrugGroup): string {
  const a = approvals(g)[0];
  return `Drug update: ${displayName(g)}${a ? ` · ${a.text}` : ""}`;
}

export function emailHtml(g: DrugGroup, o: KolOptions): string {
  const d = g.primary;
  const brand = brandOf(d);
  const generic = genericOf(d);
  const ind = indicationOf(g);
  const company = companyOf(g);
  const dose = dosageText(d);
  const mech = mechanismText(d);
  const section = (label: string, html: string | null) => html
    ? `<p style="margin:16px 0 4px"><span style="${MARK}">${label}</span></p><p style="margin:0 0 8px">${html}</p>` : "";
  return [
    `<p>Dear Doctor,</p>`,
    `<p>We at <strong>IKRIS PHARMA</strong> are glad to present the summarized updates of recently approved novel therapies.</p>`,
    section("Drug Name :", `<strong>${esc(brand ? `${brand}® (${generic})` : cap(generic))}</strong>${strengthForm(d) ? ` ${esc(strengthForm(d))}` : ""}${company ? `<br>Company: ${esc(companyText(company))}` : ""}`),
    section("Approvals:", approvals(g).map((a) => esc(a.text)).join("<br>")),
    section("Indications:", ind ? esc(ind) : null),
    section("Dosage:", dose ? esc(dose) : null),
    section(`What is ${esc(brand ? `${titleCase(brand)} (${generic})` : cap(generic))}`, mech ? `Pharmacologic class: ${esc(mech)}` : null),
    section("Full prescribing information:", prescribingLinks(g)
      .map((l) => `<a href="${esc(l.url)}" style="color:#0b63c5;text-decoration:underline">${esc(l.label)}</a>`).join("<br>") || null),
    o.guideline.trim() ? section("Guideline note:", esc(o.guideline.trim()).replace(/\n/g, "<br>")) : "",
    o.disclaimer.trim() ? section("Disclaimer:", esc(o.disclaimer.trim()).replace(/\n/g, "<br>")) : "",
    `<p style="margin-top:18px">Best Regards,<br>${esc(o.signature)}</p>`,
  ].filter(Boolean).join("\n");
}

export function whatsappText(g: DrugGroup, o: KolOptions): string {
  const d = g.primary;
  const brand = brandOf(d);
  const generic = genericOf(d);
  const company = companyOf(g);
  const ind = indicationOf(g);
  const mech = mechanismText(d);
  const first = [
    `*${brand ? `${brand}® (${generic})` : cap(generic)}*${strengthForm(d) ? ` ${strengthForm(d)}` : ""}${company ? ` from ${companyText(company)}` : ""}.`,
    approvals(g).map((a) => a.text).join(", ") + ".",
    ind ? ind.replace(/\s+/g, " ") : "",
    dosageText(d) ? `Dosage: ${dosageText(d)}.` : "",
  ].filter(Boolean).join(" ");
  return [
    "Dear Doctor,",
    "We are glad to present the summarized updates of recently approved novel therapies.",
    `*Drug Name :*\n${first}`,
    mech ? `*Pharmacologic class:* ${mech}` : "",
    o.guideline.trim() ? `*Guideline note:*\n${o.guideline.trim()}` : "",
    o.disclaimer.trim() ? `*Disclaimer:* ${o.disclaimer.trim()}` : "",
    `Best Regards,\n${o.signature}`,
  ].filter(Boolean).join("\n\n");
}

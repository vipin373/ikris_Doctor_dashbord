"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Dialog } from "@/components/ui/misc";
import { api } from "@/lib/api";
import type { Department, Facets } from "@/lib/types";
import { DEPARTMENT_LABEL } from "@/lib/utils";

const OTHER = "__other__";

const EMPTY = {
  doctor_name: "", sub_department: "", sub_other: "", specialty: "", qualification: "", category: "",
  institute: "", institute_address: "", city: "", state: "", country: "India",
  contact_number: "", whatsapp_number: "", same_whatsapp: true, email: "",
  date_of_birth: "", date_of_anniversary: "", bdm: "", nsm: "", notes: "",
};

interface CreateResult { id: string; created: boolean; existing_name: string | null }

/** "Add doctor" button + form. Admin chooses the department; NPP / Rare Disease users add to their own. */
export function AddDoctorButton({ department, subDepartment }: { department?: Department; subDepartment?: string }) {
  const { me } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [existing, setExisting] = React.useState<CreateResult | null>(null);
  const allowed = (me?.departments ?? []) as Department[];
  const [dept, setDept] = React.useState<Department | "">(department ?? (allowed.length === 1 ? allowed[0] : ""));
  const [f, setF] = React.useState({ ...EMPTY, sub_department: subDepartment ?? "" });
  const { data: facets } = useQuery({ queryKey: ["facets"], queryFn: () => api.get<Facets>("/doctors/facets"), enabled: open });

  if (!me || allowed.length === 0) return null;
  const subs = (facets?.sub_departments ?? []).filter((s) => s.department === dept).map((s) => s.value);
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((p) => ({ ...p, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));

  const reset = () => {
    setF({ ...EMPTY, sub_department: subDepartment ?? "" });
    setDept(department ?? (allowed.length === 1 ? allowed[0] : ""));
    setError(null);
    setExisting(null);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setExisting(null);
    if (!dept) return setError("Choose the department.");
    if (!f.doctor_name.trim()) return setError("Enter the doctor's name.");
    if (!f.email.trim() && !f.contact_number.trim() && !f.whatsapp_number.trim()) {
      return setError("Add at least an email, a mobile or a WhatsApp number, so the doctor can be contacted.");
    }
    setSaving(true);
    try {
      const sub = f.sub_department === OTHER ? f.sub_other : f.sub_department;
      const res = await api.post<CreateResult>("/doctors", {
        department: dept, doctor_name: f.doctor_name, sub_department: sub || null, specialty: f.specialty || null,
        qualification: f.qualification || null, category: f.category || null, institute: f.institute || null,
        institute_address: f.institute_address || null, city: f.city || null, state: f.state || null, country: f.country || null,
        contact_number: f.contact_number || null,
        whatsapp_number: (f.same_whatsapp ? f.contact_number : f.whatsapp_number) || null,
        email: f.email || null, date_of_birth: f.date_of_birth || null, date_of_anniversary: f.date_of_anniversary || null,
        bdm: f.bdm || null, nsm: f.nsm || null, notes: f.notes || null,
      });
      if (!res.created) {
        setExisting(res);
        return;
      }
      toast.success(`${f.doctor_name.trim()} added to ${DEPARTMENT_LABEL[dept]}.`);
      qc.invalidateQueries({ queryKey: ["doctors"] });
      qc.invalidateQueries({ queryKey: ["facets"] });
      setOpen(false);
      reset();
      router.push(`/doctors/${res.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the doctor");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button size="sm" onClick={() => { reset(); setOpen(true); }}>
        <UserPlus className="h-3.5 w-3.5" />Add doctor
      </Button>
      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }} wide
        title="Add doctor"
        description="Adds the doctor to the dashboard directory. The Google Sheet is not changed.">
        <form id="add-doctor-form" onSubmit={save} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="ad-dept">Department *</Label>
            <Select id="ad-dept" value={dept} disabled={!!department || allowed.length === 1}
              onChange={(e) => { setDept(e.target.value as Department); setF((p) => ({ ...p, sub_department: "" })); }}>
              {allowed.length > 1 && <option value="">Choose…</option>}
              {allowed.map((d) => <option key={d} value={d}>{DEPARTMENT_LABEL[d]}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor="ad-sub">Sub-department</Label>
            <Select id="ad-sub" value={f.sub_department} onChange={set("sub_department")} disabled={!dept}>
              <option value="">{facets ? "—" : "Loading…"}</option>
              {subs.map((s) => <option key={s} value={s}>{s}</option>)}
              {f.sub_department && f.sub_department !== OTHER && !subs.includes(f.sub_department) && (
                <option value={f.sub_department}>{f.sub_department}</option>
              )}
              <option value={OTHER}>Other…</option>
            </Select>
            {f.sub_department === OTHER && (
              <Input className="mt-1.5" placeholder="Sub-department name" value={f.sub_other} onChange={set("sub_other")} maxLength={80} />
            )}
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="ad-name">Doctor name *</Label>
            <Input id="ad-name" required autoFocus placeholder="Dr. Asha Rao" value={f.doctor_name} onChange={set("doctor_name")} maxLength={200} />
          </div>
          <div>
            <Label htmlFor="ad-spec">Specialty</Label>
            <Input id="ad-spec" placeholder={dept === "NPP" ? "ONC / HEMA" : "Paed Neuro, Genetics…"} value={f.specialty} onChange={set("specialty")} maxLength={120} />
          </div>
          <div>
            <Label htmlFor="ad-qual">Qualification</Label>
            <Input id="ad-qual" placeholder="MBBS, MD, DM" value={f.qualification} onChange={set("qualification")} maxLength={200} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="ad-inst">Hospital / institute</Label>
            <Input id="ad-inst" value={f.institute} onChange={set("institute")} maxLength={300} />
          </div>
          <div>
            <Label htmlFor="ad-city">City</Label>
            <Input id="ad-city" value={f.city} onChange={set("city")} maxLength={80} />
          </div>
          <div>
            <Label htmlFor="ad-state">State</Label>
            <Input id="ad-state" value={f.state} onChange={set("state")} maxLength={80} />
          </div>
          <div>
            <Label htmlFor="ad-email">Email</Label>
            <Input id="ad-email" type="email" placeholder="name@hospital.org" value={f.email} onChange={set("email")} maxLength={200} />
          </div>
          <div>
            <Label htmlFor="ad-mob">Mobile</Label>
            <Input id="ad-mob" type="tel" placeholder="98765 43210" value={f.contact_number} onChange={set("contact_number")} maxLength={40} />
          </div>
          <div className="sm:col-span-2">
            <label className="flex items-center gap-2 text-[12px] text-ink-soft">
              <input type="checkbox" checked={f.same_whatsapp} onChange={set("same_whatsapp")} />
              WhatsApp number is the same as the mobile
            </label>
            {!f.same_whatsapp && (
              <Input className="mt-1.5" type="tel" placeholder="WhatsApp number" value={f.whatsapp_number} onChange={set("whatsapp_number")} maxLength={40} />
            )}
          </div>
          <details className="sm:col-span-2 rounded-[8px] border border-line px-3 py-2">
            <summary className="cursor-pointer text-[12px] font-medium text-ink">More details (optional)</summary>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="ad-cat">Category</Label>
                <Select id="ad-cat" value={f.category} onChange={set("category")}>
                  <option value="">—</option><option value="A">A</option><option value="B">B</option><option value="C">C</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="ad-country">Country</Label>
                <Input id="ad-country" value={f.country} onChange={set("country")} maxLength={80} />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="ad-addr">Hospital address</Label>
                <Input id="ad-addr" value={f.institute_address} onChange={set("institute_address")} maxLength={500} />
              </div>
              <div>
                <Label htmlFor="ad-dob">Date of birth</Label>
                <Input id="ad-dob" type="date" value={f.date_of_birth} onChange={set("date_of_birth")} />
              </div>
              <div>
                <Label htmlFor="ad-anniv">Work anniversary</Label>
                <Input id="ad-anniv" type="date" value={f.date_of_anniversary} onChange={set("date_of_anniversary")} />
              </div>
              <div>
                <Label htmlFor="ad-bdm">BDM</Label>
                <Input id="ad-bdm" value={f.bdm} onChange={set("bdm")} maxLength={120} />
              </div>
              <div>
                <Label htmlFor="ad-nsm">NSM</Label>
                <Input id="ad-nsm" value={f.nsm} onChange={set("nsm")} maxLength={120} />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="ad-notes">Notes</Label>
                <Input id="ad-notes" value={f.notes} onChange={set("notes")} maxLength={1000} />
              </div>
            </div>
          </details>
          {error && <p className="sm:col-span-2 rounded-[7px] border border-[#5c2a2a] bg-[#2a1416] px-3 py-2 text-[12px] text-[#ff9b9b]">{error}</p>}
          {existing && (
            <p className="sm:col-span-2 rounded-[7px] border border-[#5c4a1f] bg-[#2a2210] px-3 py-2 text-[12px] text-[#ffd27a]">
              This doctor is already in {dept ? DEPARTMENT_LABEL[dept] : "the directory"}
              {existing.existing_name ? ` as ${existing.existing_name}` : ""} (same email, phone, or name and hospital). Nothing was added.{" "}
              <Link className="underline" href={`/doctors/${existing.id}`} onClick={() => setOpen(false)}>Open the doctor</Link>
            </p>
          )}
        </form>
        <div className="mt-4 flex justify-end gap-2 border-t border-line pt-3">
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" form="add-doctor-form" size="sm" disabled={saving}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}Add doctor
          </Button>
        </div>
      </Dialog>
    </>
  );
}

export type Zone = "North" | "South" | "East" | "West";
export const ZONES: Zone[] = ["North", "South", "East", "West"];

export interface SchedDoctor {
  id: string;
  name: string;
  specialty: string | null;
  department: string | null;
  category: "A" | "B" | "C" | null;
  institute: string | null;
  city: string | null;
  state: string | null;
  zone: Zone | null;
  salesperson: string | null;
  has_email: boolean;
  has_whatsapp: boolean;
}

export type ReminderStatus = "PENDING" | "IN_CAMPAIGN" | "SENT" | "CANCELLED";

export interface ScheduledReminder {
  id: string;
  doctor_id: string;
  due_date: string;
  interval_days: number;
  step: number;
  step_label: string | null;
  channels: ("WHATSAPP" | "EMAIL")[];
  include_read_listen: boolean;
  re_remind_days: number | null;
  status: ReminderStatus;
  campaign_id: string | null;
  group_id: string | null;
  note: string | null;
  created_at: string;
  done_at: string | null;
  doctor: SchedDoctor | null;
}

export interface RemindersResponse {
  today: string;
  items: ScheduledReminder[];
  counts: { scheduled: number; pending: number; overdue: number; due_today: number; in_campaign: number; sent: number };
}

export type GroupColor = "blue" | "green" | "amber" | "red" | "purple" | "gold";
export const GROUP_COLORS: Record<GroupColor, string> = {
  blue: "#0099e6", green: "#00c896", amber: "#f5a623", red: "#e84545", purple: "#7c5cbf", gold: "#c9a84c",
};

export interface DoctorGroup {
  id: string;
  name: string;
  color: GroupColor;
  description: string | null;
  filters: { zone?: string; category?: string };
  doctor_ids: string[];
  created_at: string;
}

const AV = ["#2f7d6d", "#3a6fb0", "#8a5a2b", "#6a4fb3", "#a8476a", "#3d8a4f", "#9a7b2a", "#2d7b9a"];
export function avatarColor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AV[h % AV.length];
}
export function initials(name: string): string {
  const parts = name.replace(/^dr\.?\s+/i, "").split(/[\s.]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function addDaysIST(days: number): Date {
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  now.setDate(now.getDate() + days);
  return now;
}

export function shortDate(d: Date | string): string {
  const x = typeof d === "string" ? new Date(d + (d.length === 10 ? "T00:00:00" : "")) : d;
  return x.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

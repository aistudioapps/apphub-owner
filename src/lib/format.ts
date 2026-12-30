export const num = (v: number) => v.toLocaleString("en-IN");
export const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "–");
export function ago(date: Date | null, now = Date.now()): string {
  if (!date) return "never";
  const m = Math.floor((now - date.getTime()) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.floor(m / 60)} h ago`;
  return `${Math.floor(m / 1440)} days ago`;
}
export const MODULE_NAMES: Record<string, string> = {
  approvals: "Approval System", attendance: "Attendance", cabs: "Cab Booking", cards: "Card Scanner", chat: "Chat", crm: "CRM",
  dispatch: "Dispatch", eru: "Task Manager", hr: "HR", profiles: "Digital Profile", hub: "Hub (sign-in, people, settings)",
};
export const moduleName = (k: string) => MODULE_NAMES[k] ?? `${k} (custom)`;
export const OUTCOME_NAMES: Record<string, string> = {
  "auth.logout": "Sign-outs", "approvals.submitted": "Approval requests submitted", "approvals.decided": "Approval decisions made",
  "cabs.rides_booked": "Rides booked", "cabs.rides_completed": "Rides completed", "attendance.punches": "Attendance punches",
  "hr.clock_ins": "HR clock-ins", "cards.scans": "Cards scanned", "crm.leads_created": "CRM leads created", "chat.messages": "Chat messages sent",
  "dispatch.scans": "Dispatch scans",
};
export const outcomeName = (k: string) => OUTCOME_NAMES[k] ?? k;
/** Active minutes as "1h 56m" / "5m" */
export const dur = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`);
export const PRODUCT_NAMES: Record<string, string> = { apphub: "App Hub", erp: "ERP" };
export const productName = (k: string) => PRODUCT_NAMES[k] ?? k;

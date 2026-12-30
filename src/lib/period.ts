export type Per = "week" | "month" | "year";
export const PRODUCTS = ["apphub", "erp"] as const;
export type Product = (typeof PRODUCTS)[number];

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const ms = (s: string) => Date.parse(`${s}T00:00:00Z`);

export type Period = { per: Per; from: string; to: string; end: string; days: number; prev: string; next: string | null; open: boolean };

/**
 * The period (week Mon-Sun, calendar month or year) that contains `at`, cut off at D (the last complete day).
 * `prev` / `next` are days inside the neighbouring periods, for the arrows; `next` is null when that period has not started.
 */
export function periodOf(per: Per, at: string, D: string): Period {
  const t = Math.min(ms(at), ms(D));
  const a = new Date(t);
  let s: number, e: number;
  if (per === "week") { s = t - ((a.getUTCDay() + 6) % 7) * DAY; e = s + 6 * DAY; }
  else if (per === "month") { s = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1); e = Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 0); }
  else { s = Date.UTC(a.getUTCFullYear(), 0, 1); e = Date.UTC(a.getUTCFullYear(), 11, 31); }
  const to = Math.min(e, ms(D));
  return { per, from: iso(s), to: iso(to), end: iso(e), days: Math.round((to - s) / DAY) + 1, prev: iso(s - DAY), next: e + DAY <= ms(D) ? iso(e + DAY) : null, open: e > ms(D) };
}

/** Reads ?p= ?per= ?at= (anything unknown falls back to the default) */
export function readQuery(q: { p?: string; per?: string; at?: string }, D: string): { product?: Product; per: Per; at: string } {
  const product = PRODUCTS.find((x) => x === q.p);
  const per: Per = q.per === "month" || q.per === "year" ? q.per : "week";
  const at = q.at && /^\d{4}-\d{2}-\d{2}$/.test(q.at) && !Number.isNaN(ms(q.at)) ? q.at : D;
  return { product, per, at };
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dateLabel = (s: string) => `${s.slice(8)} ${MON[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
export const rangeLabel = (p: Period) => `${dateLabel(p.from)} to ${dateLabel(p.end)}`;

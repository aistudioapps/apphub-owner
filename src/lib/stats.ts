import { sql } from "drizzle-orm";
import { db } from "@/db";

type R = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { rows: R[] }).rows;
const n = (v: unknown) => Number(v ?? 0);
const d = (v: unknown) => (v ? new Date(v as string) : null);
/** The installs a query counts: labelled ones (of one company, if given), and of one product, if given. */
const scope = (companyId?: string, product?: string) =>
  sql`${companyId ? sql`i.company_id = ${companyId}::uuid` : sql`i.company_id is not null`}${product ? sql` and i.product = ${product}` : sql``}`;

/**
 * The latest COMPLETE day (yesterday, UTC): today is still being counted by every installation, and an installation reports a day only
 * after it has ended. Everything "daily" below is as of this day.
 */
export async function lastDay(): Promise<string> {
  const [r] = await rows(sql`select to_char((now() at time zone 'utc')::date - 1, 'YYYY-MM-DD') as d`);
  return String(r.d);
}

export type Health = "healthy" | "new" | "quiet" | "unused" | "dropping" | "waiting";
export const HEALTH_TEXT: Record<Health, string> = {
  healthy: "Healthy",
  new: "New (under a week)",
  quiet: "Quiet: no report for 3+ days",
  unused: "Reporting, but nobody active this week",
  dropping: "Dropping: active users halved",
  waiting: "Registered, no report yet",
};
export function healthOf(c: { lastSeen: Date | null; firstSeen: Date | null; wau: number; wauPrev: number }, now = Date.now()): Health {
  if (!c.lastSeen) return "waiting";
  if (now - c.lastSeen.getTime() > 3 * 86_400_000) return "quiet";
  if (c.firstSeen && now - c.firstSeen.getTime() < 7 * 86_400_000) return "new";
  if (c.wau === 0) return "unused";
  if (c.wauPrev >= 3 && c.wau < c.wauPrev * 0.5) return "dropping";
  return "healthy";
}

export type CompanyRow = {
  id: string; name: string; installs: number; firstSeen: Date | null; lastSeen: Date | null; registered: number; everSignedIn: boolean;
  dau: number; wau: number; wauPrev: number; mau: number; logins7: number; calls7: number; errors7: number; minutes7: number; health: Health;
};

/** One row per company (labelled installs only): users, active users, use in the last 7 days, health. */
export async function companyRows(D: string, product?: string): Promise<CompanyRow[]> {
  const sc = scope(undefined, product);
  const pf = product ? sql` and i.product = ${product}` : sql``;
  const out = await rows(sql`
    with u as (
      select i.company_id,
        count(distinct (x.install_id::text || x.code)) filter (where x.day = ${D}::date) as dau,
        count(distinct (x.install_id::text || x.code)) filter (where x.day > ${D}::date - 7) as wau,
        count(distinct (x.install_id::text || x.code)) filter (where x.day > ${D}::date - 14 and x.day <= ${D}::date - 7) as wau_prev,
        count(distinct (x.install_id::text || x.code)) as mau,
        coalesce(sum(x.calls) filter (where x.day > ${D}::date - 7), 0) as calls7,
        coalesce(sum(x.errors) filter (where x.day > ${D}::date - 7), 0) as errors7,
        coalesce(sum(x.minutes) filter (where x.day > ${D}::date - 7), 0) as minutes7
      from install_user_days x join installs i on i.id = x.install_id
      where ${sc} and x.day > ${D}::date - 30 and x.day <= ${D}::date group by 1),
    l as (
      select i.company_id, coalesce(sum(y.logins) filter (where y.day > ${D}::date - 7 and y.day <= ${D}::date), 0) as logins7, coalesce(sum(y.logins), 0) as logins_all
      from install_days y join installs i on i.id = y.install_id where ${sc} group by 1),
    r as (
      select i.company_id, sum(lt.registered) as registered
      from installs i join lateral (select registered from install_days z where z.install_id = i.id order by day desc limit 1) lt on true
      where ${sc} group by 1)
    select c.id, c.name,
      (select count(*) from installs i where i.company_id = c.id${pf})::int as installs,
      (select min(first_seen) from installs i where i.company_id = c.id${pf}) as first_seen,
      (select max(last_seen) from installs i where i.company_id = c.id${pf}) as last_seen,
      coalesce(r.registered, 0) as registered, coalesce(l.logins_all, 0) as logins_all, coalesce(l.logins7, 0) as logins7,
      coalesce(u.dau, 0) as dau, coalesce(u.wau, 0) as wau, coalesce(u.wau_prev, 0) as wau_prev, coalesce(u.mau, 0) as mau,
      coalesce(u.calls7, 0) as calls7, coalesce(u.errors7, 0) as errors7, coalesce(u.minutes7, 0) as minutes7
    from companies c left join u on u.company_id = c.id left join l on l.company_id = c.id left join r on r.company_id = c.id
    ${product ? sql`where exists (select 1 from installs i where i.company_id = c.id and i.product = ${product})` : sql``}
    order by c.name`);
  return out.map((x) => {
    const row = {
      id: String(x.id), name: String(x.name), installs: n(x.installs), firstSeen: d(x.first_seen), lastSeen: d(x.last_seen), registered: n(x.registered),
      everSignedIn: n(x.logins_all) > 0 || n(x.mau) > 0, dau: n(x.dau), wau: n(x.wau), wauPrev: n(x.wau_prev), mau: n(x.mau),
      logins7: n(x.logins7), calls7: n(x.calls7), errors7: n(x.errors7), minutes7: n(x.minutes7),
    };
    return { ...row, health: healthOf(row) };
  });
}

export type Install = {
  id: string; companyId: string | null; companyName: string | null; label: string | null; product: string; appVersion: string | null; modules: string[];
  firstSeen: Date; lastSeen: Date | null; lastReportDay: string | null; stopped: boolean; registered: number; dau: number;
};
export async function installRows(D: string, companyId?: string): Promise<Install[]> {
  const out = await rows(sql`
    select i.id, i.company_id, c.name as company_name, i.label, i.product, i.app_version, i.modules, i.first_seen, i.last_seen, i.last_report_day, i.stopped,
      coalesce((select registered from install_days z where z.install_id = i.id order by day desc limit 1), 0) as registered,
      (select count(distinct code) from install_user_days x where x.install_id = i.id and x.day = ${D}::date) as dau
    from installs i left join companies c on c.id = i.company_id
    ${companyId ? sql`where i.company_id = ${companyId}::uuid` : sql``}
    order by (i.company_id is null) desc, c.name nulls last, i.first_seen desc`);
  return out.map((x) => ({
    id: String(x.id), companyId: x.company_id ? String(x.company_id) : null, companyName: x.company_name ? String(x.company_name) : null,
    label: x.label ? String(x.label) : null, product: String(x.product), appVersion: x.app_version ? String(x.app_version) : null, modules: (x.modules as string[]) ?? [],
    firstSeen: new Date(x.first_seen as string), lastSeen: d(x.last_seen), lastReportDay: x.last_report_day ? String(x.last_report_day).slice(0, 10) : null,
    stopped: Boolean(x.stopped), registered: n(x.registered), dau: n(x.dau),
  }));
}

export type DayPoint = { day: string; active: number; logins: number; failedLogins: number; calls: number; errors: number; minutes: number; registered: number };
/** The last `span` days up to D: active people, sign-ins, calls, errors, minutes. For one company, or (no id) all labelled companies. */
export async function series(D: string, span: number, companyId?: string, product?: string): Promise<DayPoint[]> {
  const who = scope(companyId, product);
  const out = await rows(sql`
    select to_char(g, 'YYYY-MM-DD') as day, coalesce(a.active, 0) as active, coalesce(a.calls, 0) as calls, coalesce(a.errors, 0) as errors, coalesce(a.minutes, 0) as minutes,
      coalesce(l.logins, 0) as logins, coalesce(l.failed, 0) as failed, coalesce(l.registered, 0) as registered
    from generate_series(${D}::date - (${span - 1})::int, ${D}::date, interval '1 day') g
    left join (select x.day, count(distinct (x.install_id::text || x.code)) as active, sum(x.calls) as calls, sum(x.errors) as errors, sum(x.minutes) as minutes
      from install_user_days x join installs i on i.id = x.install_id where ${who} and x.day > ${D}::date - (${span})::int group by x.day) a on a.day = g::date
    left join (select y.day, sum(y.logins) as logins, sum(y.failed_logins) as failed, sum(y.registered) as registered
      from install_days y join installs i on i.id = y.install_id where ${who} and y.day > ${D}::date - (${span})::int group by y.day) l on l.day = g::date
    order by g`);
  return out.map((x) => ({ day: String(x.day), active: n(x.active), logins: n(x.logins), failedLogins: n(x.failed), calls: n(x.calls), errors: n(x.errors), minutes: n(x.minutes), registered: n(x.registered) }));
}

export type ModuleRow = { module: string; last: string | null; enabledCompanies: number; activeCompanies: number; users30: number; calls30: number; errors30: number; slow30: number; minutes30: number };
/** Per module, over the last 30 days: who has it switched on, who actually uses it, how much. */
export async function moduleRows(D: string, companyId?: string, product?: string, span = 30): Promise<ModuleRow[]> {
  const who = scope(companyId, product);
  const used = await rows(sql`
    select x.module, count(distinct i.company_id) as active_companies, count(distinct (x.install_id::text || x.code)) as users30,
      sum(x.calls) as calls, sum(x.errors) as errors, sum(x.slow) as slow, sum(x.minutes) as minutes, to_char(max(x.day), 'YYYY-MM-DD') as last
    from install_user_days x join installs i on i.id = x.install_id
    where ${who} and x.day > ${D}::date - ${span}::int and x.day <= ${D}::date group by x.module`);
  const on = await rows(sql`select m as module, count(distinct i.company_id) as c from installs i, unnest(i.modules) m where ${who} group by m`);
  const map = new Map<string, ModuleRow>();
  const get = (m: string) => map.get(m) ?? map.set(m, { module: m, last: null, enabledCompanies: 0, activeCompanies: 0, users30: 0, calls30: 0, errors30: 0, slow30: 0, minutes30: 0 }).get(m)!;
  for (const x of on) get(String(x.module)).enabledCompanies = n(x.c);
  for (const x of used) Object.assign(get(String(x.module)), { last: x.last ? String(x.last) : null, activeCompanies: n(x.active_companies), users30: n(x.users30), calls30: n(x.calls), errors30: n(x.errors), slow30: n(x.slow), minutes30: n(x.minutes) });
  return [...map.values()].sort((a, b) => b.calls30 - a.calls30 || b.enabledCompanies - a.enabledCompanies);
}

export type OutcomeRow = { metric: string; last30: number; prev30: number };
export async function outcomeRows(D: string, companyId?: string, product?: string): Promise<OutcomeRow[]> {
  const who = scope(companyId, product);
  const out = await rows(sql`
    select o.metric,
      coalesce(sum(o.n) filter (where o.day > ${D}::date - 30), 0) as last30,
      coalesce(sum(o.n) filter (where o.day > ${D}::date - 60 and o.day <= ${D}::date - 30), 0) as prev30
    from install_outcome_days o join installs i on i.id = o.install_id
    where ${who} and o.day > ${D}::date - 60 and o.day <= ${D}::date group by o.metric order by 2 desc`);
  return out.map((x) => ({ metric: String(x.metric), last30: n(x.last30), prev30: n(x.prev30) }));
}

export type Cohort = { week: string; size: number; retained: number[] };
/** Weekly cohorts of a company: people grouped by the week they were first seen, and how many were active n weeks later. */
export async function cohorts(companyId: string): Promise<Cohort[]> {
  const out = await rows(sql`
    with u as (select x.install_id, x.code, x.day from install_user_days x join installs i on i.id = x.install_id where i.company_id = ${companyId}::uuid group by 1, 2, 3),
    f as (select install_id, code, min(day) as first from u group by 1, 2)
    select to_char(date_trunc('week', f.first), 'YYYY-MM-DD') as cohort,
      ((date_trunc('week', u.day)::date - date_trunc('week', f.first)::date) / 7)::int as wk,
      count(distinct (f.install_id::text || f.code)) as people
    from f join u using (install_id, code) group by 1, 2 order by 1, 2`);
  const m = new Map<string, number[]>();
  for (const x of out) { const a = m.get(String(x.cohort)) ?? []; a[n(x.wk)] = n(x.people); m.set(String(x.cohort), a); }
  return [...m].slice(-8).map(([week, a]) => ({ week, size: a[0] ?? 0, retained: Array.from({ length: 8 }, (_, i) => a[i] ?? -1) }));
}

export async function totals(product?: string): Promise<{ installs: number; unlabelled: number; stopped: number }> {
  const [r] = await rows(sql`select count(*)::int as installs, count(*) filter (where company_id is null)::int as unlabelled, count(*) filter (where stopped)::int as stopped from installs i ${product ? sql`where i.product = ${product}` : sql``}`);
  return { installs: n(r.installs), unlabelled: n(r.unlabelled), stopped: n(r.stopped) };
}

export type PeriodTotals = { people: number; calls: number; errors: number; minutes: number; companies: number };
/** Whole-period numbers between two days (inclusive): distinct active people, calls, errors, active minutes. */
export async function periodTotals(from: string, to: string, product?: string): Promise<PeriodTotals> {
  const [r] = await rows(sql`
    select count(distinct (x.install_id::text || x.code)) as people, coalesce(sum(x.calls), 0) as calls, coalesce(sum(x.errors), 0) as errors,
      coalesce(sum(x.minutes), 0) as minutes, count(distinct i.company_id) as companies
    from install_user_days x join installs i on i.id = x.install_id
    where ${scope(undefined, product)} and x.day between ${from}::date and ${to}::date`);
  return { people: n(r.people), calls: n(r.calls), errors: n(r.errors), minutes: n(r.minutes), companies: n(r.companies) };
}

export type ProductRow = { product: string; installs: number; companies: number; people: number; calls: number; minutes: number };
/** The same period numbers, one row per product. */
export async function productRows(from: string, to: string): Promise<ProductRow[]> {
  const out = await rows(sql`
    select i.product, count(distinct i.id) as installs, count(distinct i.company_id) as companies,
      count(distinct (x.install_id::text || x.code)) as people, coalesce(sum(x.calls), 0) as calls, coalesce(sum(x.minutes), 0) as minutes
    from installs i left join install_user_days x on x.install_id = i.id and x.day between ${from}::date and ${to}::date
    where i.company_id is not null group by i.product order by i.product`);
  return out.map((x) => ({ product: String(x.product), installs: n(x.installs), companies: n(x.companies), people: n(x.people), calls: n(x.calls), minutes: n(x.minutes) }));
}

export type PersonRow = { code: string; company: string | null; calls: number; minutes: number; last: string; top: string };
/** The busiest anonymous people of the period (most active minutes first). `code` means nothing outside its own installation. */
export async function topPeople(from: string, to: string, product: string | undefined, limit: number): Promise<PersonRow[]> {
  const out = await rows(sql`
    with m as (
      select x.install_id, x.code, x.module, sum(x.calls) as calls, sum(x.minutes) as minutes, max(x.day) as last
      from install_user_days x join installs i on i.id = x.install_id
      where ${scope(undefined, product)} and x.day between ${from}::date and ${to}::date group by 1, 2, 3)
    select m.code, c.name as company, sum(m.calls) as calls, sum(m.minutes) as minutes, to_char(max(m.last), 'YYYY-MM-DD') as last, (array_agg(m.module order by m.calls desc))[1] as top
    from m join installs i on i.id = m.install_id left join companies c on c.id = i.company_id
    group by m.install_id, m.code, c.name order by 4 desc, 3 desc limit ${limit}`);
  return out.map((x) => ({ code: String(x.code), company: x.company ? String(x.company) : null, calls: n(x.calls), minutes: n(x.minutes), last: String(x.last), top: String(x.top) }));
}

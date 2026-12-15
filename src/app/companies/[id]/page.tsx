import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { renameCompany } from "@/app/actions";
import { LineChart } from "@/components/Chart";
import { Nav } from "@/components/Nav";
import { db } from "@/db";
import { companies } from "@/db/schema";
import { ago, moduleName, num, outcomeName, pct } from "@/lib/format";
import { requireOwner } from "@/lib/owner-auth";
import { cohorts, companyRows, HEALTH_TEXT, installRows, lastDay, moduleRows, outcomeRows, series } from "@/lib/stats";

export const dynamic = "force-dynamic";

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwner();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [co] = await db.select().from(companies).where(eq(companies.id, id));
  if (!co) notFound();
  const D = await lastDay();
  const [rowsAll, inst, daily, modules, outcomes, coh] = await Promise.all([companyRows(D), installRows(D, id), series(D, 90, id), moduleRows(D, id), outcomeRows(D, id), cohorts(id)]);
  const c = rowsAll.find((r) => r.id === id)!;
  const days = daily.map((p) => p.day);
  const maxCalls = Math.max(1, ...modules.map((m) => m.calls30));
  return (
    <>
      <Nav />
      <main>
        <p className="small"><Link href="/">← Overview</Link></p>
        <h1>{co.name} <span className={`pill ${c.health}`}>{c.health}</span></h1>
        <p className="mut">{HEALTH_TEXT[c.health]} · last report {ago(c.lastSeen)} · {c.installs} install{c.installs === 1 ? "" : "s"}</p>
        <div className="kpis">
          {[["Registered users", c.registered], ["Active yesterday", c.dau], ["Active this week", c.wau], ["Active this month", c.mau], ["Sign-ins this week", c.logins7], ["Calls this week", c.calls7]].map(([l, v]) => (
            <div key={l as string} className="card kpi"><b>{num(v as number)}</b><span>{l}</span></div>
          ))}
        </div>
        <p className="mut small">Adoption: {pct(c.mau, c.registered)} of registered users were active in the last 30 days · stickiness {pct(c.dau, c.mau)} · error rate {pct(c.errors7, c.calls7)} this week.</p>

        <div className="two">
          <section className="card"><h2 style={{ marginTop: 0 }}>Active people and sign-ins, 90 days</h2>
            <LineChart days={days} series={[{ name: "active people", color: "var(--acc)", values: daily.map((p) => p.active) }, { name: "sign-ins", color: "var(--c2)", values: daily.map((p) => p.logins) }]} /></section>
          <section className="card"><h2 style={{ marginTop: 0 }}>Calls and errors, 90 days</h2>
            <LineChart days={days} series={[{ name: "calls", color: "var(--c3)", values: daily.map((p) => p.calls) }, { name: "errors", color: "var(--bad)", values: daily.map((p) => p.errors) }]} /></section>
        </div>

        <h2>Features used (last 30 days)</h2>
        <div className="scroll"><table>
          <thead><tr><th>Module</th><th>On?</th><th className="num">People</th><th className="num">Share of active people</th><th className="num">Calls</th><th className="num">Errors</th><th className="num">Active minutes</th></tr></thead>
          <tbody>{modules.map((m) => (
            <tr key={m.module}><td>{moduleName(m.module)}</td><td>{m.enabledCompanies ? "on" : m.module === "hub" ? "" : "off"}</td><td className="num">{num(m.users30)}</td><td className="num">{pct(m.users30, c.mau)}</td>
              <td className="num">{num(m.calls30)} <span style={{ display: "inline-block", width: 60, verticalAlign: "middle" }}><span className="bar" style={{ display: "block" }}><i style={{ width: `${(m.calls30 / maxCalls) * 100}%` }} /></span></span></td>
              <td className="num">{num(m.errors30)}</td><td className="num">{num(m.minutes30)}</td></tr>))}</tbody>
        </table></div>

        <h2>Work getting done</h2>
        <div className="scroll"><table>
          <thead><tr><th>What</th><th className="num">Last 30 days</th><th className="num">Before</th></tr></thead>
          <tbody>{outcomes.length === 0 && <tr><td colSpan={3} className="mut">Nothing reported yet.</td></tr>}
            {outcomes.map((o) => <tr key={o.metric}><td>{outcomeName(o.metric)}</td><td className="num">{num(o.last30)}</td><td className="num">{num(o.prev30)}</td></tr>)}</tbody>
        </table></div>

        <h2>Do people come back? (weekly groups, by the week first seen)</h2>
        <div className="scroll"><table className="heat">
          <thead><tr><th>First seen (week of)</th><th className="num">People</th>{Array.from({ length: 8 }, (_, i) => <th key={i}>Week {i}</th>)}</tr></thead>
          <tbody>{coh.length === 0 && <tr><td colSpan={10} className="mut">Not enough data yet.</td></tr>}
            {coh.map((r) => (
              <tr key={r.week}><td>{r.week}</td><td className="num">{r.size}</td>
                {r.retained.map((v, i) => v < 0 ? <td key={i} /> : <td key={i} style={{ background: `color-mix(in srgb, var(--acc) ${r.size ? Math.round((v / r.size) * 70) : 0}%, transparent)` }}>{pct(v, r.size)}</td>)}</tr>))}</tbody>
        </table></div>

        <h2>Installs of this company</h2>
        <div className="scroll"><table>
          <thead><tr><th>Install</th><th>Version</th><th>Modules on</th><th className="num">Registered</th><th className="num">Active yday</th><th>Last report</th></tr></thead>
          <tbody>{inst.map((i) => <tr key={i.id}><td>{i.label ?? i.id.slice(0, 8)}</td><td>{i.appVersion ?? "–"}</td><td>{i.modules.map(moduleName).join(", ") || "–"}</td><td className="num">{num(i.registered)}</td><td className="num">{i.dau}</td><td>{ago(i.lastSeen)}</td></tr>)}</tbody>
        </table></div>

        <h2>Rename</h2>
        <form action={renameCompany} className="inline"><input type="hidden" name="companyId" value={co.id} />
          <input name="name" defaultValue={co.name} required maxLength={80} /><input name="note" defaultValue={co.note ?? ""} placeholder="Note (only you see it)" maxLength={400} /><button className="btn ghost">Save</button></form>
      </main>
    </>
  );
}

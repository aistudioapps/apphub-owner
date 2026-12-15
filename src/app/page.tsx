import Link from "next/link";
import { Bar, LineChart } from "@/components/Chart";
import { Nav } from "@/components/Nav";
import { ago, moduleName, num, outcomeName, pct } from "@/lib/format";
import { requireOwner } from "@/lib/owner-auth";
import { companyRows, HEALTH_TEXT, lastDay, moduleRows, outcomeRows, series, totals } from "@/lib/stats";

export const dynamic = "force-dynamic";

export default async function Overview() {
  await requireOwner();
  const D = await lastDay();
  const [companies, t, daily, modules, outcomes] = await Promise.all([companyRows(D), totals(), series(D, 60), moduleRows(D), outcomeRows(D)]);
  const sum = (f: (c: (typeof companies)[number]) => number) => companies.reduce((a, c) => a + f(c), 0);
  const active7 = companies.filter((c) => c.wau > 0).length;
  const funnel: [string, number][] = [
    ["Installs registered", t.installs],
    ["Labelled as a company", companies.reduce((a, c) => a + c.installs, 0)],
    ["Someone signed in", companies.filter((c) => c.everSignedIn).length],
    ["Active in the last 7 days", active7],
  ];
  const attention = companies.filter((c) => ["quiet", "unused", "dropping"].includes(c.health));
  return (
    <>
      <Nav />
      <main>
        <h1>Overview</h1>
        <p className="mut">Anonymous usage reported by each installation. Daily figures are for {D} (UTC), the last complete day.</p>
        {t.unlabelled > 0 && <p className="card"><b>{t.unlabelled} install{t.unlabelled === 1 ? "" : "s"} not yet labelled.</b> They are left out of every total below. <Link href="/installs">Label them</Link>.</p>}
        <div className="kpis">
          {[["Companies", companies.length], ["Registered users", sum((c) => c.registered)], ["Active yesterday", sum((c) => c.dau)], ["Active this week", sum((c) => c.wau)], ["Active this month", sum((c) => c.mau)], ["Companies active this week", active7]].map(([l, v]) => (
            <div key={l as string} className="card kpi"><b>{num(v as number)}</b><span>{l}</span></div>
          ))}
        </div>

        <div className="two">
          <section className="card"><h2 style={{ marginTop: 0 }}>Active people per day, last 60 days</h2>
            <LineChart days={daily.map((p) => p.day)} series={[{ name: "active people", color: "var(--acc)", values: daily.map((p) => p.active) }, { name: "sign-ins", color: "var(--c2)", values: daily.map((p) => p.logins) }]} />
          </section>
          <section className="card"><h2 style={{ marginTop: 0 }}>From installed to actively used</h2>
            <div className="funnel">{funnel.map(([l, v]) => <div key={l}><span>{l}</span><Bar value={v} max={funnel[0][1]} /><b>{v}</b></div>)}</div>
            <p className="mut small">Calls per day: {num(daily.at(-1)?.calls ?? 0)} · errors: {num(daily.at(-1)?.errors ?? 0)} · active minutes: {num(daily.at(-1)?.minutes ?? 0)}</p>
          </section>
        </div>

        {attention.length > 0 && (
          <section><h2>Needs attention</h2>
            <div className="card">{attention.map((c) => <div key={c.id}><Link href={`/companies/${c.id}`}>{c.name}</Link> <span className={`pill ${c.health}`}>{HEALTH_TEXT[c.health]}</span></div>)}</div>
          </section>
        )}

        <h2>Companies</h2>
        <div className="scroll"><table>
          <thead><tr><th>Company</th><th className="num">Installs</th><th className="num">Registered</th><th className="num">Active yday</th><th className="num">Active 7d</th><th className="num">Active 30d</th><th className="num">Stickiness</th><th className="num">Sign-ins 7d</th><th className="num">Calls 7d</th><th className="num">Error rate</th><th>Last report</th><th>Health</th></tr></thead>
          <tbody>{companies.length === 0 && <tr><td colSpan={12} className="mut">No company yet. Installs appear on the Installs page after their first report; attach a company to each.</td></tr>}
            {companies.map((c) => (
              <tr key={c.id}>
                <td><Link href={`/companies/${c.id}`}>{c.name}</Link></td><td className="num">{c.installs}</td><td className="num">{num(c.registered)}</td>
                <td className="num">{c.dau}</td><td className="num">{c.wau}</td><td className="num">{c.mau}</td><td className="num">{pct(c.dau, c.mau)}</td>
                <td className="num">{num(c.logins7)}</td><td className="num">{num(c.calls7)}</td><td className="num">{pct(c.errors7, c.calls7)}</td>
                <td>{ago(c.lastSeen)}</td><td><span className={`pill ${c.health}`}>{c.health}</span></td>
              </tr>
            ))}</tbody>
        </table></div>
        <p className="mut small">Stickiness = active yesterday ÷ active in 30 days. Health: quiet = no report for 3+ days; dropping = active people this week under half of last week.</p>

        <h2>Which features are used (last 30 days)</h2>
        <div className="scroll"><table>
          <thead><tr><th>Module</th><th className="num">Companies with it on</th><th className="num">Companies using it</th><th className="num">People</th><th className="num">Calls</th><th className="num">Errors</th><th className="num">Slow</th><th className="num">Active minutes</th></tr></thead>
          <tbody>{modules.map((m) => <tr key={m.module}><td>{moduleName(m.module)}</td><td className="num">{m.enabledCompanies || "–"}</td><td className="num">{m.activeCompanies}</td><td className="num">{num(m.users30)}</td><td className="num">{num(m.calls30)}</td><td className="num">{num(m.errors30)}</td><td className="num">{num(m.slow30)}</td><td className="num">{num(m.minutes30)}</td></tr>)}</tbody>
        </table></div>

        <h2>Work getting done (last 30 days vs the 30 before)</h2>
        <div className="scroll"><table>
          <thead><tr><th>What</th><th className="num">Last 30 days</th><th className="num">Before</th><th className="num">Change</th></tr></thead>
          <tbody>{outcomes.length === 0 && <tr><td colSpan={4} className="mut">Nothing reported yet.</td></tr>}
            {outcomes.map((o) => <tr key={o.metric}><td>{outcomeName(o.metric)}</td><td className="num">{num(o.last30)}</td><td className="num">{num(o.prev30)}</td><td className="num">{o.prev30 ? `${o.last30 >= o.prev30 ? "+" : ""}${Math.round(((o.last30 - o.prev30) / o.prev30) * 100)}%` : "–"}</td></tr>)}</tbody>
        </table></div>
      </main>
    </>
  );
}

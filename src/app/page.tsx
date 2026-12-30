import Link from "next/link";
import { LineChart } from "@/components/Chart";
import { Bar, DayChart, Ranking, Section } from "@/components/Chart";
import { Nav } from "@/components/Nav";
import { PrintButton } from "@/components/PrintButton";
import { ago, dur, moduleName, num, outcomeName, pct, productName } from "@/lib/format";
import { requireOwner } from "@/lib/owner-auth";
import { dateLabel, type Per, periodOf, rangeLabel, readQuery } from "@/lib/period";
import { companyRows, HEALTH_TEXT, lastDay, moduleRows, outcomeRows, periodTotals, productRows, series, topPeople, totals } from "@/lib/stats";

export const dynamic = "force-dynamic";

const TABS: [Per, string][] = [["week", "Weekly"], ["month", "Monthly"], ["year", "Yearly"]];

export default async function Overview({ searchParams }: { searchParams: Promise<{ p?: string; per?: string; at?: string }> }) {
  await requireOwner();
  const D = await lastDay();
  const { product, per, at } = readQuery(await searchParams, D);
  const P = periodOf(per, at, D);
  const [companies, t, T, daily, modules, outcomes, byProduct, people, long] = await Promise.all([
    companyRows(D, product), totals(product), periodTotals(P.from, P.to, product), series(P.to, P.days, undefined, product),
    moduleRows(P.to, undefined, product, P.days), outcomeRows(D, undefined, product), productRows(P.from, P.to), topPeople(P.from, P.to, product, 100), series(D, 60, undefined, product),
  ]);
  const q = (o: { per?: string; at?: string }) => {
    const s = new URLSearchParams();
    if (product) s.set("p", product);
    s.set("per", o.per ?? per);
    if (o.at) s.set("at", o.at);
    return `/?${s}`;
  };
  const sum = (f: (c: (typeof companies)[number]) => number) => companies.reduce((a, c) => a + f(c), 0);
  const active7 = companies.filter((c) => c.wau > 0).length;
  const funnel: [string, number][] = [
    ["Installs registered", t.installs], ["Labelled as a company", companies.reduce((a, c) => a + c.installs, 0)],
    ["Someone signed in", companies.filter((c) => c.everSignedIn).length], ["Active in the last 7 days", active7],
  ];
  const attention = companies.filter((c) => ["quiet", "unused", "dropping"].includes(c.health));
  const byCalls = [...modules].sort((a, b) => b.calls30 - a.calls30);
  const byTime = [...modules].sort((a, b) => b.minutes30 - a.minutes30);
  const least = byCalls.filter((m) => m.calls30 === byCalls.at(-1)?.calls30 && (m.enabledCompanies > 0 || m.calls30 > 0));
  const label = (m: { module: string }) => moduleName(m.module);
  const days = daily.map((d) => d.day);
  const code = (c: string) => c.slice(0, 4).toUpperCase();
  return (
    <>
      <Nav />
      <main>
        <div className="crumbs">Owner › Overview{product ? ` › ${productName(product)}` : ""}</div>
        <div className="pagehead">
          <div>
            <h1>Usage overview{product ? `: ${productName(product)}` : ""}</h1>
            <p className="mut">Who uses what, how often and for how long, across every installation{product ? "" : " of every product"}. People are anonymous codes; no names are stored here.</p>
          </div>
          <div className="actions"><a className="btn ghost" href={`/api/export?${new URLSearchParams({ ...(product ? { p: product } : {}), per, at })}`}>Excel (CSV)</a><PrintButton /></div>
        </div>
        <div className="bar2">
          <nav className="tabs" aria-label="Period">{TABS.map(([k, l]) => <Link key={k} href={q({ per: k, at })} aria-current={k === per ? "page" : undefined}>{l}</Link>)}</nav>
          <div className="range">
            <Link href={q({ at: P.prev })} aria-label="Previous period" title="Previous period">‹</Link>
            <b>{rangeLabel(P)}</b>
            {P.next ? <Link href={q({ at: P.next })} aria-label="Next period" title="Next period">›</Link> : <span aria-hidden>›</span>}
          </div>
        </div>

        <Section title="Please note" sub="Read this before using the numbers">
          <ul className="notes">
            {t.unlabelled > 0 && <li><b>{t.unlabelled} install{t.unlabelled === 1 ? "" : "s"} not yet labelled.</b> They are left out of every number below. <Link href="/installs">Label them</Link>.</li>}
            {P.open && <li>This {per} is not over yet. The numbers are up to {dateLabel(P.to)}, the last complete day (UTC).</li>}
            <li>Calls are the actions people took in a module. Time is only the time someone was actually working: an idle or hidden tab is not counted.</li>
          </ul>
        </Section>

        <Section title="Summary" sub="The main numbers for this period">
          <div className="tiles">
            <div><span>People who were active</span><b>{num(T.people)}</b></div>
            <div><span>Calls (actions taken)</span><b>{num(T.calls)}</b></div>
            <div><span>Time spent in apps</span><b>{dur(T.minutes)}</b></div>
            <div className="w2"><span>Most used module</span><b className="txt">{byCalls[0] && byCalls[0].calls30 > 0 ? `${label(byCalls[0])} (${num(byCalls[0].calls30)} calls)` : "–"}</b></div>
            <div className="w2"><span>Least used module</span><b className="txt">{least.length ? `${least.slice(0, 2).map(label).join(", ")}${least.length > 2 ? ` and ${least.length - 2} more` : ""} (${num(least[0].calls30)} calls)` : "–"}</b></div>
            <div><span>Companies active</span><b>{num(T.companies)}</b></div>
            <div><span>Registered users</span><b>{num(sum((c) => c.registered))}</b></div>
            <div><span>Error rate</span><b>{pct(T.errors, T.calls)}</b></div>
          </div>
        </Section>

        <Section title="Right now" sub={`Active people as of ${dateLabel(D)} (UTC), the last complete day, whatever period is chosen above`}>
          <div className="kpis" style={{ margin: 0 }}>
            {[["Companies", companies.length], ["Registered users", sum((c) => c.registered)], ["Active yesterday", sum((c) => c.dau)], ["Active this week", sum((c) => c.wau)], ["Active this month", sum((c) => c.mau)], ["Companies active this week", active7]].map(([l, v]) => (
              <div key={l as string} className="card kpi"><b>{num(v as number)}</b><span>{l}</span></div>
            ))}
          </div>
        </Section>

        <div className="two">
          <Section title="Active people per day, last 60 days" sub="Active people and sign-ins">
            <LineChart days={long.map((p) => p.day)} series={[{ name: "active people", color: "var(--acc)", values: long.map((p) => p.active) }, { name: "sign-ins", color: "var(--c2)", values: long.map((p) => p.logins) }]} />
            <div className="legend"><span><i style={{ background: "var(--acc)" }} />active people</span><span><i style={{ background: "var(--c2)" }} />sign-ins</span></div>
          </Section>
          <Section title="From installed to actively used" sub="How far each install has got">
            <div className="funnel">{funnel.map(([l, v]) => <div key={l}><span>{l}</span><Bar value={v} max={funnel[0][1]} /><b>{v}</b></div>)}</div>
            <p className="mut small">Calls per day: {num(long.at(-1)?.calls ?? 0)} · errors: {num(long.at(-1)?.errors ?? 0)} · active minutes: {num(long.at(-1)?.minutes ?? 0)}</p>
          </Section>
        </div>

        {!product && (
          <Section title="By product" sub="The same period, one row for each product">
            <div className="scroll"><table>
              <thead><tr><th>Product</th><th className="num">Companies</th><th className="num">Installs</th><th className="num">People</th><th className="num">Calls</th><th className="num">Time spent</th><th /></tr></thead>
              <tbody>{byProduct.length === 0 && <tr><td colSpan={7} className="mut">No labelled installs yet.</td></tr>}
                {byProduct.map((r) => <tr key={r.product}><td><b>{productName(r.product)}</b></td><td className="num">{r.companies}</td><td className="num">{r.installs}</td><td className="num">{num(r.people)}</td><td className="num">{num(r.calls)}</td><td className="num">{dur(r.minutes)}</td><td><Link href={`/?p=${r.product}&per=${per}&at=${at}`}>Open</Link></td></tr>)}</tbody>
            </table></div>
          </Section>
        )}

        <div className="two">
          <Section title="How many calls each module had" sub="Every action a person took in the module, most first"><Ranking rows={byCalls.map((m) => ({ label: label(m), value: m.calls30, text: num(m.calls30) }))} empty="No module reported yet." /></Section>
          <Section title="Time spent in each module" sub="Only the time someone was actually working in it"><Ranking rows={byTime.map((m) => ({ label: label(m), value: m.minutes30, text: dur(m.minutes30) }))} empty="No module reported yet." /></Section>
        </div>

        <Section title="Day by day" sub="Top: calls each day. Bottom: time spent each day.">
          <p className="cap">Calls (total {num(T.calls)})</p>
          <DayChart days={days} values={daily.map((d) => d.calls)} fmt={num} label="Calls per day" />
          <p className="cap">Time spent (total {dur(T.minutes)})</p>
          <DayChart days={days} values={daily.map((d) => d.minutes)} fmt={dur} label="Active minutes per day" />
        </Section>

        <Section title="The 10 people who spent the most time" sub="Time spent in all modules together. Each person is an anonymous code.">
          <Ranking rows={people.slice(0, 10).map((p) => ({ label: `Person ${code(p.code)}${p.company ? ` · ${p.company}` : ""}`, value: p.minutes, text: dur(p.minutes) }))} />
        </Section>

        <Section title="Every module" sub="The most used module first">
          <div className="scroll"><table>
            <thead><tr><th>Module</th><th className="num">Companies with it on</th><th className="num">Companies using it</th><th className="num">People</th><th className="num">Calls</th><th className="num">Time spent</th><th className="num">Avg per call</th><th className="num">Errors</th><th className="num">Slow</th><th>Last used</th></tr></thead>
            <tbody>{byCalls.map((m) => <tr key={m.module}><td><b>{label(m)}</b></td><td className="num">{m.enabledCompanies || "–"}</td><td className="num">{m.activeCompanies}</td><td className="num">{num(m.users30)}</td><td className="num">{num(m.calls30)}</td><td className="num">{dur(m.minutes30)}</td><td className="num">{m.calls30 ? `${(m.minutes30 / m.calls30).toFixed(1)}m` : "–"}</td><td className="num">{num(m.errors30)}</td><td className="num">{num(m.slow30)}</td><td>{m.last ? dateLabel(m.last) : "Never"}</td></tr>)}
              {byCalls.length === 0 && <tr><td colSpan={10} className="mut">No module reported yet.</td></tr>}</tbody>
          </table></div>
        </Section>

        <Section title="Companies" sub="Health is as of the last complete day, whatever period is chosen above">
          {attention.length > 0 && <p className="attn"><b>Needs attention:</b> {attention.map((c) => <span key={c.id}><Link href={`/companies/${c.id}`}>{c.name}</Link> <span className={`pill ${c.health}`}>{HEALTH_TEXT[c.health]}</span></span>)}</p>}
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
          <p className="mut small pad">Stickiness = active yesterday ÷ active in 30 days. Quiet = no report for 3+ days; dropping = active people this week under half of last week.</p>
        </Section>

          <Section title="Work getting done" sub="Last 30 days against the 30 before">
            <div className="scroll"><table>
              <thead><tr><th>What</th><th className="num">Last 30</th><th className="num">Before</th><th className="num">Change</th></tr></thead>
              <tbody>{outcomes.length === 0 && <tr><td colSpan={4} className="mut">Nothing reported yet.</td></tr>}
                {outcomes.map((o) => <tr key={o.metric}><td>{outcomeName(o.metric)}</td><td className="num">{num(o.last30)}</td><td className="num">{num(o.prev30)}</td><td className="num">{o.prev30 ? `${o.last30 >= o.prev30 ? "+" : ""}${Math.round(((o.last30 - o.prev30) / o.prev30) * 100)}%` : "–"}</td></tr>)}</tbody>
            </table></div>
          </Section>

        <Section title="Every person" sub={`The person who spent the most time first${people.length === 100 ? " (the first 100)" : ""}`}>
          <div className="scroll tall"><table>
            <thead><tr><th>Person</th><th>Company</th><th className="num">Calls</th><th className="num">Time spent</th><th>Most used module</th><th>Last active</th></tr></thead>
            <tbody>{people.length === 0 && <tr><td colSpan={6} className="mut">Nobody was active in this period.</td></tr>}
              {people.map((p, i) => <tr key={i}><td><b>Person {code(p.code)}</b></td><td>{p.company ?? "–"}</td><td className="num">{num(p.calls)}</td><td className="num">{dur(p.minutes)}</td><td>{moduleName(p.top)}</td><td>{dateLabel(p.last)}</td></tr>)}</tbody>
          </table></div>
        </Section>

        <Section title="How these numbers are counted">
          <ul className="notes">
            <li>People: a person is an anonymous code that only means something inside its own installation. The same human in two installations counts twice.</li>
            <li>Calls: each action a person took in a module. Time spent: the clock stops after 5 minutes without activity, or when the tab is hidden or closed.</li>
            <li>Daily numbers are by UTC day. A period never includes today, because every installation reports a day only after it has ended.</li>
            <li>Unlabelled installs are not counted anywhere. Stopped installs stop reporting and stop counting.</li>
          </ul>
        </Section>
      </main>
    </>
  );
}

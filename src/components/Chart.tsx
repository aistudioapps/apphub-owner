/** A line chart drawn as plain SVG (no script): one or more series over the same days, with a value shown on hover. */
export type Series = { name: string; color: string; values: number[] };

const W = 640, H = 190, L = 36, R = 8, T = 10, B = 22;

export function LineChart({ days, series, area = true }: { days: string[]; series: Series[]; area?: boolean }) {
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const top = max <= 5 ? Math.ceil(max) : Math.ceil(max / 5) * 5;
  const x = (i: number) => L + (days.length <= 1 ? 0 : (i / (days.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const ticks = [0, top / 2, top];
  const labelAt = [0, Math.floor((days.length - 1) / 2), days.length - 1];
  return (
    <>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Line chart of ${series.map((s) => s.name).join(", ")} over ${days.length} days`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="currentColor" strokeOpacity={0.12} />
            <text x={L - 5} y={y(t) + 4} textAnchor="end">{Math.round(t)}</text>
          </g>
        ))}
        {labelAt.map((i) => <text key={i} x={x(i)} y={H - 5} textAnchor={i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}>{days[i]?.slice(5)}</text>)}
        {series.map((s, k) => (
          <g key={s.name}>
            {area && k === 0 && s.values.length > 1 && (
              <polygon fill={s.color} fillOpacity={0.12} points={`${x(0)},${y(0)} ${s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} ${x(s.values.length - 1)},${y(0)}`} />
            )}
            <polyline fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
            {s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={5} fill="transparent"><title>{`${days[i]}: ${v} ${s.name}`}</title></circle>)}
          </g>
        ))}
      </svg>
      {series.length > 1 && <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>}
    </>
  );
}

export function Bar({ value, max, color }: { value: number; max: number; color?: string }) {
  return <div className="bar"><i style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%`, background: color }} /></div>;
}

/** A titled banner with a white body, the building block of the report-style pages. `fold` makes it collapsible (closed until opened). */
export function Section({ title, sub, children, className, fold, id, flush }: { title: string; sub?: string; children: React.ReactNode; className?: string; fold?: boolean; id?: string; flush?: boolean }) {
  const cls = `sec${flush ? " flush" : ""}${className ? ` ${className}` : ""}`;
  const head = <><h2>{title}</h2>{sub && <p>{sub}</p>}</>;
  return fold
    ? <details className={`${cls} fold`} id={id}><summary>{head}</summary><div className="body">{children}</div></details>
    : <section className={cls} id={id}><header>{head}</header><div className="body">{children}</div></section>;
}

/** Horizontal bars: a label, a bar sized against the largest value, and the value in bold. Long lists show `limit` rows and fold the rest. */
export function Ranking({ rows, empty = "Nothing in this period.", limit = 12, color }: { rows: { label: string; value: number; text: string }[]; empty?: string; limit?: number; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="mut">{empty}</p>;
  const line = (r: (typeof rows)[number], i: number) => (
    <div key={`${r.label}${i}`}><span title={r.label}>{r.label}</span><i style={{ width: `${Math.max(r.value > 0 ? 0.6 : 0, (r.value / max) * 100)}%` }} /><b>{r.text}</b></div>
  );
  return (
    <div className="rank" style={color ? ({ "--bc": color } as React.CSSProperties) : undefined}>
      {rows.slice(0, limit).map(line)}
      {rows.length > limit && <details><summary>Show {rows.length - limit} more</summary><div className="rank">{rows.slice(limit).map((r, i) => line(r, i + limit))}</div></details>}
    </div>
  );
}

/** One line over days with the value written at each point (only the ends and the peak when there are many days). */
export function DayChart({ days, values, fmt, label, color = "var(--tl)" }: { days: string[]; values: number[]; fmt: (v: number) => string; label: string; color?: string }) {
  const W = 560, H = 150, L = 24, R = 24, T = 30, B = 26;
  const max = Math.max(1, ...values), many = values.length > 14, peak = values.indexOf(Math.max(...values));
  const x = (i: number) => L + (values.length <= 1 ? (W - L - R) / 2 : (i / (values.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const ticks = values.length <= 7 ? values.map((_, i) => i) : [0, 1, 2, 3, 4, 5, 6].map((k) => Math.round((k / 6) * (values.length - 1)));
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const tick = (d: string) => `${d.slice(8)} ${MON[Number(d.slice(5, 7)) - 1]}${days.length > 60 ? ` ${d.slice(2, 4)}` : ""}`;
  return (
    <svg className="chart day" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="currentColor" strokeOpacity={0.15} />
      {ticks.map((i) => <text key={i} x={x(i)} y={H - 6} textAnchor="middle">{tick(days[i])}</text>)}
      {values.length > 1 && <polygon fill={color} fillOpacity={0.1} points={`${x(0)},${H - B} ${values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} ${x(values.length - 1)},${H - B}`} />}
      <polyline fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
      {values.map((v, i) => (
        <g key={i}>
          <circle cx={x(i)} cy={y(v)} r={many ? 2 : 4} fill={color}><title>{`${days[i]}: ${fmt(v)}`}</title></circle>
          {(!many || i === 0 || i === values.length - 1 || i === peak) && <text className="val" x={x(i)} y={y(v) - 9} textAnchor="middle">{fmt(v)}</text>}
        </g>
      ))}
    </svg>
  );
}

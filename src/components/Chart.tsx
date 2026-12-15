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

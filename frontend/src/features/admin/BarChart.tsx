import type { DayCount } from '../../api/types'

/** Simple SVG bar chart with a data-table alternative (accessible without sight or a pointer). */
export function BarChart({ data, label, color = '#4f46e5' }: { data: DayCount[]; label: string; color?: string }) {
  const max = Math.max(1, ...data.map((d) => d.count))
  const w = 600
  const h = 140
  const gap = 2
  const bw = data.length ? Math.max(2, w / data.length - gap) : 0
  return (
    <figure className="chart">
      <figcaption><strong>{label}</strong></figcaption>
      <svg viewBox={`0 0 ${w} ${h + 18}`} role="img" aria-label={`${label}: ${data.reduce((a, d) => a + d.count, 0)} in total over ${data.length} days`}>
        <line x1="0" x2={w} y1={h} y2={h} stroke="#c7d2fe" />
        {data.map((d, i) => {
          const bh = (d.count / max) * (h - 8)
          return (
            <rect key={d.date} x={i * (bw + gap)} y={h - bh} width={bw} height={bh} rx="2" fill={color}>
              <title>{`${d.date}: ${d.count}`}</title>
            </rect>
          )
        })}
        {data.length > 0 && (
          <>
            <text x="0" y={h + 14} fontSize="11" fill="#4b4a8f">{data[0].date}</text>
            <text x={w} y={h + 14} fontSize="11" fill="#4b4a8f" textAnchor="end">{data[data.length - 1].date}</text>
          </>
        )}
      </svg>
      <details>
        <summary>View as table</summary>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Data table (scrollable)">
          <table className="table">
            <thead><tr><th>Date (UTC)</th><th>Count</th></tr></thead>
            <tbody>{data.map((d) => <tr key={d.date}><td>{d.date}</td><td>{d.count}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}

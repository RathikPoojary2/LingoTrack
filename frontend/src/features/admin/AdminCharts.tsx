import type { DayCount } from '../../api/types'

/** Area chart of a daily series (real analytics data) with an accessible summary and a data-table alternative. */
export function AreaChart({ data, label, color = '#7560d9' }: { data: DayCount[]; label: string; color?: string }) {
  const w = 640
  const h = 170
  const max = Math.max(1, ...data.map((d) => d.count))
  const x = (i: number) => (data.length <= 1 ? w / 2 : (i / (data.length - 1)) * w)
  const y = (v: number) => h - 10 - (v / max) * (h - 30)
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d.count).toFixed(1)}`).join(' ')
  const area = data.length ? `${line} L${x(data.length - 1)} ${h - 10} L${x(0)} ${h - 10} Z` : ''
  const total = data.reduce((a, d) => a + d.count, 0)
  const id = `ag-${label.replace(/\W+/g, '')}`
  return (
    <figure className="ap-chart">
      <svg viewBox={`0 0 ${w} ${h + 20}`} role="img" aria-label={`${label}: ${total} in total over ${data.length} days, peak ${max} in a day`}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.45" />
            <stop offset="1" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((f) => <line key={f} x1="0" x2={w} y1={y(max * f)} y2={y(max * f)} stroke="#29264f" strokeOpacity="0.1" />)}
        {data.length > 1 && <path d={area} fill={`url(#${id})`} />}
        {data.length > 0 && <path d={line} fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />}
        {data.length === 1 && <circle cx={x(0)} cy={y(data[0].count)} r="4" fill={color} />}
        {data.length > 0 && (
          <>
            <text x="0" y={h + 14} fontSize="11">{data[0].date}</text>
            <text x={w} y={h + 14} fontSize="11" textAnchor="end">{data[data.length - 1].date}</text>
            <text x="4" y="12" fontSize="11">{max}</text>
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

export interface Slice { label: string; value: number; color: string }

/** Donut with the total in the middle and a legend (colour is never the only cue: the legend prints every value). */
export function Donut({ slices, total, caption }: { slices: Slice[]; total: number; caption: string }) {
  const r = 52
  const c = 2 * Math.PI * r
  let offset = 0
  return (
    <figure className="ap-donut">
      <svg viewBox="0 0 140 140" role="img" aria-label={`${caption}: ${slices.map((s) => `${s.label} ${s.value}`).join(', ')}`}>
        <circle cx="70" cy="70" r={r} fill="none" stroke="#29264f" strokeOpacity="0.1" strokeWidth="18" />
        {total > 0 && slices.map((s) => {
          const len = (s.value / total) * c
          const el = <circle key={s.label} cx="70" cy="70" r={r} fill="none" stroke={s.color} strokeWidth="18" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 70 70)" />
          offset += len
          return el
        })}
        <text x="70" y="68" textAnchor="middle" fontSize="22" fontWeight="800" className="ap-donut-num">{total.toLocaleString()}</text>
        <text x="70" y="86" textAnchor="middle" fontSize="10">{caption}</text>
      </svg>
      <ul className="ap-legend">
        {slices.map((s) => (
          <li key={s.label}><i style={{ background: s.color }} aria-hidden /> {s.label} <strong>{s.value.toLocaleString()}</strong></li>
        ))}
      </ul>
    </figure>
  )
}

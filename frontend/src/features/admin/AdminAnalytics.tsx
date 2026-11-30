import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { admin } from '../../api/endpoints'
import { QueryView } from '../../ui/primitives'
import { AreaChart } from './AdminCharts'
import { BarChart } from './BarChart'
import { LanguageTag } from './flags'

/** Analytics derived from the existing GET /admin/analytics endpoint (real stored data only). */
export default function AdminAnalytics() {
  const [days, setDays] = useState(30)
  const analytics = useQuery({ queryKey: ['admin', 'analytics', days], queryFn: () => admin.analytics(days) })
  return (
    <div className="ap-stack">
      <header className="ap-page-head">
        <div>
          <h1>Analytics</h1>
          <p>Learning activity, completion and performance from stored data.</p>
        </div>
        <label className="ap-inline">
          <span className="ap-inline-label">Period</span>
          <select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[7, 30, 90, 365].map((d) => <option key={d} value={d}>Last {d} days</option>)}
          </select>
        </label>
      </header>
      <QueryView query={analytics} rows={3}>
        {(a) => (
          <>
            <section className="ap-ribbon" aria-label="Active users">
              <Metric label="Active today" value={a.active_summary.daily} />
              <Metric label="Active this week" value={a.active_summary.weekly} />
              <Metric label="Active this month" value={a.active_summary.monthly} />
              <Metric label="Practice answers" value={a.practice.answers_total} note={`${a.practice.accuracy_percent}% correct`} />
              <Metric label="Practising learners" value={a.practice.learners} />
            </section>
            <div className="ap-grid-2">
              <section className="ap-panel"><h2>New users</h2><AreaChart data={a.new_users} label="New users per day" /></section>
              <section className="ap-panel"><h2>Active users</h2><AreaChart data={a.active_users} label="Active users per day" color="#2f9e6b" /></section>
            </div>
            <section className="ap-panel">
              <h2>Practice answers per day</h2>
              <BarChart data={a.practice.answers_per_day} label="Practice answers per day" color="#2a8fa8" />
            </section>
            <div className="ap-grid-2">
              <section className="ap-panel">
                <h2>Popular learning languages</h2>
                {a.popular_learning_languages.length === 0 ? <p className="muted">No data for this period.</p> : (
                  <ul className="ap-lang-list">
                    {a.popular_learning_languages.map((l) => (
                      <li key={l.language_code}><LanguageTag code={l.language_code} name={l.name} /><strong>{l.learners} learners</strong></li>
                    ))}
                  </ul>
                )}
              </section>
              <Table title="Exercise performance" head={['Type', 'Answers', 'Accuracy']} rows={a.exercise_performance.map((e) => [e.type.replace('_', ' '), e.answers, `${e.accuracy_percent}%`])} />
            </div>
            <Table title="Course completion" head={['Course', 'Started', 'Completed', 'Rate']} rows={a.course_completion.map((c) => [c.title, c.learners_started, c.learners_completed, `${c.completion_rate_percent}%`])} />
            <Table title="Unit completion" head={['Unit', 'Course', 'Started', 'Passed', 'Rate']} rows={a.unit_completion.map((u) => [u.title, u.course_slug, u.started, u.passed, `${u.completion_rate_percent}%`])} />
            <Table title="Hardest questions" head={['Question', 'Type', 'Answers', 'Accuracy']} rows={a.hardest_questions.map((q) => [q.prompt, q.type.replace('_', ' '), q.answers, `${q.accuracy_percent}%`])} />
          </>
        )}
      </QueryView>
    </div>
  )
}

function Metric({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <div className="ap-stat">
      <strong>{value.toLocaleString()}</strong>
      <span className="ap-stat-label">{label}</span>
      {note && <small>{note}</small>}
    </div>
  )
}

function Table({ title, head, rows }: { title: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <section className="ap-panel">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="muted">No data for this period.</p>
      ) : (
        <div className="table-wrap" tabIndex={0} role="region" aria-label={`${title} (scrollable)`}>
          <table className="table">
            <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  )
}

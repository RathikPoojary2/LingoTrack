import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Activity, BookA, FileQuestion, Globe, GraduationCap, Layers, Users } from 'lucide-react'
import { admin } from '../../api/endpoints'
import { useAuth } from '../../auth/auth'
import { QueryView, useReducedMotion } from '../../ui/primitives'
import { RegionScene } from '../../ui/scenes'
import { Guard } from '../../ui/three/Showcase3D'
import { useRenderer } from '../../ui/three/graphics'
import { AreaChart, Donut } from './AdminCharts'
import { LanguageTag } from './flags'
import { STATE_LABEL, useCatalog } from './adminData'

const Kingdom3D = lazy(() => import('../../ui/three/world/Kingdom3D'))

function KingdomHero() {
  const { user } = useAuth()
  const reduce = useReducedMotion()
  const renderer = useRenderer()
  const catalog = useCatalog()
  const [failed, setFailed] = useState(false)
  const onProject = useCallback(() => {}, [])
  const courses = useMemo(() => catalog.courses.data ?? [], [catalog.courses.data])
  const kingdom = useMemo(() => courses.map((c) => ({ id: c.id, published: c.is_published })), [courses])
  const use3d = renderer === 'webgl' && !failed && courses.length > 0
  const first = (user?.name ?? 'Admin').split(' ')[0]

  return (
    <section className="kd-hero" data-renderer={use3d ? 'webgl' : 'svg'} aria-labelledby="ap-welcome">
      <div className="kd-scene" aria-hidden>
        {use3d ? (
          <Guard fallback={<RegionScene kind="castle" className="kd-flat" />} onError={() => setFailed(true)}>
            <Suspense fallback={<RegionScene kind="castle" className="kd-flat" />}>
              <Kingdom3D courses={kingdom} animate={!reduce} onFail={() => setFailed(true)} onProject={onProject} />
            </Suspense>
          </Guard>
        ) : (
          <RegionScene kind="castle" className="kd-flat" />
        )}
      </div>
      <div className="kd-welcome">
        <h1 id="ap-welcome">Welcome back, {first}!</h1>
        <p>Manage the learning world and keep every language's course complete for your learners.</p>
      </div>
      <ul className="kd-pins" aria-label="Courses in the kingdom">
        {courses.map((c) => {
          const status = catalog.status.find((s) => s.language.code === c.language_code)
          return (
            <li key={c.id} className={`kd-pin ${c.is_published ? '' : 'is-draft'}`}>
              <Link to="/admin/courses">
                <LanguageTag code={c.language_code} name={status?.language.name ?? c.language_code} />
                <span className="kd-pin-meta">{c.units_count} units - {c.is_published ? 'published' : 'draft'}</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default function AdminOverview() {
  const [days, setDays] = useState(30)
  const overview = useQuery({ queryKey: ['admin', 'overview'], queryFn: admin.overview })
  const analytics = useQuery({ queryKey: ['admin', 'analytics', days], queryFn: () => admin.analytics(days) })
  const recent = useQuery({ queryKey: ['admin', 'users', '', '', '', 0, 'recent'], queryFn: () => admin.users({ limit: 6, offset: 0 }) })
  const catalog = useCatalog()
  const learningLanguages = (catalog.languages.data ?? []).filter((l) => l.is_learning_language && l.is_active)

  return (
    <div className="ap-stack">
      <KingdomHero />

      <QueryView query={overview} rows={2}>
        {(o) => (
          <section className="ap-ribbon" aria-label="Platform totals">
            <Stat icon={Users} value={o.users_total} label="Total users" note={`${o.active_users_30d} active in 30 days`} />
            <Stat icon={Globe} value={learningLanguages.length} label="Learning languages" note={`${o.languages_active} languages active`} />
            <Stat icon={GraduationCap} value={o.courses_published} label="Published courses" note={`${o.courses_total} in total`} />
            <Stat icon={Layers} value={o.units_published} label="Published units" note={`${o.units_total - o.units_published} in draft`} />
            <Stat icon={FileQuestion} value={o.questions_published} label="Published questions" note={`${o.questions_total - o.questions_published} draft, ${o.questions_total} total`} />
            <Stat icon={BookA} value={o.vocabulary_total} label="Vocabulary words" note="across all courses" />
          </section>
        )}
      </QueryView>

      <div className="ap-grid-2">
        <section className="ap-panel" aria-labelledby="g-h">
          <div className="ap-panel-head">
            <h2 id="g-h">User growth</h2>
            <label className="ap-inline">
              <span className="sr-only">Period</span>
              <select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {[7, 30, 90].map((d) => <option key={d} value={d}>Last {d} days</option>)}
              </select>
            </label>
          </div>
          <QueryView query={analytics} rows={2}>
            {(a) => <AreaChart data={a.new_users} label="New users per day" />}
          </QueryView>
        </section>

        <section className="ap-panel" aria-labelledby="al-h">
          <div className="ap-panel-head"><h2 id="al-h">Active learners by language</h2></div>
          <QueryView query={analytics} rows={2}>
            {(a) => {
              const max = Math.max(1, ...a.popular_learning_languages.map((l) => l.learners))
              return a.popular_learning_languages.length === 0 ? <p className="muted">No learners have chosen a language yet.</p> : (
                <ul className="ap-bars">
                  {a.popular_learning_languages.map((l) => (
                    <li key={l.language_code}>
                      <LanguageTag code={l.language_code} name={l.name} />
                      <span className="ap-bar"><span style={{ width: `${(l.learners / max) * 100}%` }} /></span>
                      <strong>{l.learners}</strong>
                    </li>
                  ))}
                </ul>
              )
            }}
          </QueryView>
        </section>
      </div>

      <div className="ap-grid-3">
        <section className="ap-panel" aria-labelledby="lo-h">
          <div className="ap-panel-head"><h2 id="lo-h">Languages overview</h2><Link to="/admin/languages" className="ap-more">Manage</Link></div>
          {catalog.languages.isPending ? <p className="muted">Loading...</p> : (
            <ul className="ap-lang-list">
              {catalog.status.map((s) => (
                <li key={s.language.code}>
                  <LanguageTag code={s.language.code} name={s.language.name} all />
                  <span className={`ap-state is-${s.state}`}>{STATE_LABEL[s.state]}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="ap-panel" aria-labelledby="cs-h">
          <div className="ap-panel-head"><h2 id="cs-h">Content status</h2><Link to="/admin/questions" className="ap-more">Questions</Link></div>
          <QueryView query={overview} rows={2}>
            {(o) => (
              <Donut
                caption="questions"
                total={o.questions_total}
                slices={[
                  { label: 'Published', value: o.questions_published, color: '#2f9e6b' },
                  { label: 'Draft', value: o.questions_total - o.questions_published, color: '#2a8fa8' },
                ]}
              />
            )}
          </QueryView>
        </section>

        <section className="ap-panel" aria-labelledby="cp-h">
          <div className="ap-panel-head"><h2 id="cp-h">Course progress</h2><Link to="/admin/analytics" className="ap-more">Analytics</Link></div>
          <QueryView query={analytics} rows={2}>
            {(a) => a.course_completion.length === 0 ? <p className="muted">No course data yet.</p> : (
              <ul className="ap-progress">
                {a.course_completion.map((c) => (
                  <li key={c.course_id}>
                    <span>{c.title}</span>
                    <span className="ap-bar"><span style={{ width: `${c.completion_rate_percent}%` }} /></span>
                    <small>{c.learners_completed}/{c.learners_started} learners finished ({c.completion_rate_percent}%)</small>
                  </li>
                ))}
              </ul>
            )}
          </QueryView>
        </section>
      </div>

      <div className="ap-grid-2 ap-wide-left">
        <section className="ap-panel" aria-labelledby="ru-h">
          <div className="ap-panel-head"><h2 id="ru-h">Recent users</h2><Link to="/admin/users" className="ap-more">View all</Link></div>
          <QueryView query={recent} rows={3}>
            {(p) => p.items.length === 0 ? <p className="muted">No users yet.</p> : (
              <div className="table-wrap" tabIndex={0} role="region" aria-label="Recent users (scrollable)">
                <table className="table">
                  <thead><tr><th>Name</th><th>Learning</th><th>Level</th><th>Status</th><th>Joined</th></tr></thead>
                  <tbody>
                    {p.items.map((u) => (
                      <tr key={u.id}>
                        <td>{u.name}</td>
                        <td>{u.learning_language ? <LanguageTag code={u.learning_language.code} name={u.learning_language.name} /> : '-'}</td>
                        <td>{u.level ?? '-'}</td>
                        <td><span className={`chip ${u.status === 'active' ? 'chip-green' : 'chip-coral'}`}>{u.status}</span></td>
                        <td>{new Date(u.created_at).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </QueryView>
        </section>

        <section className="ap-panel" aria-labelledby="pa-h">
          <div className="ap-panel-head"><h2 id="pa-h"><Activity size={18} aria-hidden /> Platform activity</h2><Link to="/admin/activity" className="ap-more">Details</Link></div>
          <QueryView query={analytics} rows={2}>
            {(a) => (
              <ul className="ap-activity">
                {a.active_users.slice(-5).reverse().map((d, i) => (
                  <li key={d.date}><span>{d.date}</span><strong>{d.count}</strong> active, <strong>{a.new_users.slice(-5).reverse()[i]?.count ?? 0}</strong> new</li>
                ))}
              </ul>
            )}
          </QueryView>
          <p className="muted small">An event-by-event activity feed is not available from the backend yet.</p>
        </section>
      </div>
    </div>
  )
}

function Stat({ icon: Icon, value, label, note }: { icon: typeof Users; value: number; label: string; note: string }) {
  return (
    <div className="ap-stat">
      <span className="ap-stat-icon" aria-hidden><Icon size={20} /></span>
      <strong>{value.toLocaleString()}</strong>
      <span className="ap-stat-label">{label}</span>
      <small>{note}</small>
    </div>
  )
}

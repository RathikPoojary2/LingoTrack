import { lazy, Suspense, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Check, Compass, Lock, Mic, RefreshCcw } from 'lucide-react'
import { learn } from '../../api/endpoints'
import type { DashboardOut, SectionOut, UnitSummary } from '../../api/types'
import { useI18n, type MessageKey } from '../../i18n/i18n'
import { Mascot } from '../../ui/Mascot'
import { ErrorState, ProgressBar, useReducedMotion } from '../../ui/primitives'
import { Guard } from '../../ui/three/Showcase3D'
import { useRenderer } from '../../ui/three/graphics'
import { sceneForSection, unitIcon, WorldBackdrop, type SceneKind } from '../../ui/scenes'

const World3D = lazy(() => import('../../ui/three/world/World3D'))

/** Decorative names for the regions. Which sections exist, their order and every unit's lock state come from the backend. */
const REGION_NAME: Partial<Record<SceneKind, MessageKey>> = {
  woods: 'world.woods',
  library: 'world.library',
  village: 'world.village',
  portal: 'world.portal',
}

interface Placed { unit: UnitSummary; section: SectionOut; x: number; y: number; index: number }

/** Places every unit over its section island: sections share the width, units spread along the island with a gentle zig-zag. */
function layout(sections: SectionOut[]): Placed[] {
  const placed: Placed[] = []
  let index = 0
  sections.forEach((section, s) => {
    const k = section.units.length
    section.units.forEach((unit, j) => {
      const cell = 1 / sections.length
      const x = (s * cell + cell * (0.17 + (k <= 1 ? 0.33 : (0.66 * j) / (k - 1)))) * 100
      placed.push({ unit, section, x, y: 50 + (index % 2 ? 8 : -6), index })
      index++
    })
  })
  return placed
}

function StopButton({ p, selected, recommended, onSelect }: { p: Placed; selected: boolean; recommended: boolean; onSelect: () => void }) {
  const { t } = useI18n()
  const Icon = unitIcon(p.unit.slug)
  const label = `${p.unit.title}: ${t(`map.status.${p.unit.status}` as const)}${recommended ? `. ${t('world.next')}` : ''}`
  return (
    <button type="button" className={`wnode ${selected ? 'is-selected' : ''}`} aria-pressed={selected} aria-label={label} onClick={onSelect}>
      <span className={`portal portal-${p.unit.status} ${recommended ? 'is-recommended' : ''}`} aria-hidden>
        <span className="portal-ring" />
        {p.unit.status === 'completed' ? <Check size={26} strokeWidth={3.5} /> : p.unit.status === 'locked' ? <Lock size={22} /> : <Icon size={26} />}
      </span>
      <span className="node-label">{p.unit.title}</span>
    </button>
  )
}

/**
 * The dashboard world. Built entirely from the course tree the server returns (GET /courses/{id}) and the dashboard payload, so locked,
 * available, in-progress and completed look exactly like the server says and the recommended stop is the one the dashboard names.
 * Selecting a stop only inspects it; entering is possible only when the server reports the unit as open.
 * Wide screens get an illustrated island world; narrow screens get the same stops as a vertical, tappable region list.
 */
export function WorldMap({ dashboard }: { dashboard: DashboardOut }) {
  const { t } = useI18n()
  const recommendedId = dashboard.continue_learning?.unit_id
  const courses = useQuery({ queryKey: ['courses'], queryFn: learn.courses, staleTime: 60_000 })
  const courseId = courses.data?.[0]?.id
  const course = useQuery({ queryKey: ['course', courseId], queryFn: () => learn.course(courseId as string), enabled: !!courseId, staleTime: 60_000 })
  const [picked, setPicked] = useState<string | null>(null)
  const renderer = useRenderer()
  const reduce = useReducedMotion()
  const navigate = useNavigate()
  const [failed3d, setFailed3d] = useState(false)
  const sections: SectionOut[] = useMemo(() => course.data?.sections ?? [], [course.data])
  const placed = useMemo(() => layout(sections), [sections])

  if (courses.isError) return <ErrorState error={courses.error} onRetry={() => void courses.refetch()} />
  if (course.isError) return <ErrorState error={course.error} onRetry={() => void course.refetch()} />
  if (!courseId || placed.length === 0) {
    return (
      <section className="panel world-map" aria-labelledby="wm-h">
        <h2 id="wm-h">{t('world.map.title')}</h2>
        <p className="muted">{t('map.noCourse.text')}</p>
      </section>
    )
  }

  const regionName = (s: SectionOut) => {
    const key = REGION_NAME[sceneForSection(s.slug)]
    return key ? t(key) : s.title
  }
  const selectedId = picked ?? recommendedId ?? placed.find((p) => p.unit.status !== 'locked')?.unit.id ?? placed[0].unit.id
  const sel = placed.find((p) => p.unit.id === selectedId) ?? placed[0]
  const isQuest = sel.unit.id === recommendedId
  const path = placed.reduce((d, p, i, a) => (i === 0 ? `M${p.x} ${p.y}` : `${d} C${(a[i - 1].x + p.x) / 2} ${a[i - 1].y}, ${(a[i - 1].x + p.x) / 2} ${p.y}, ${p.x} ${p.y}`), '')
  const kinds = sections.map((s) => sceneForSection(s.slug))
  const open = sel.unit.status !== 'locked'

  const use3d = renderer === 'webgl' && !failed3d
  const coarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches
  const pick3d = (id: string) => {
    const target = placed.find((x) => x.unit.id === id)
    if (!target) return
    // first click inspects; clicking the selected, server-open portal again enters it (locked portals never navigate)
    if (id === selectedId && target.unit.status !== 'locked') navigate(`/app/learn/unit/${id}`)
    else setPicked(id)
  }
  const flatBackdrop = <WorldBackdrop kinds={kinds} />
  const flat = (
    <>
      {flatBackdrop}
      <svg className="world-canvas-path" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden focusable="false">
        <path d={path} className="trail-base" vectorEffect="non-scaling-stroke" />
        <path d={path} className="trail-dash" vectorEffect="non-scaling-stroke" />
      </svg>
      {sections.map((s2, i) => (
        <span key={s2.id} className="world-region-tag" style={{ left: `${((i + 0.5) / sections.length) * 100}%` }}>{regionName(s2)}</span>
      ))}
      <span className="world-ghost-tag" style={{ left: '4%', top: '8%' }}><Lock size={12} aria-hidden /> {t('world.runes')} - {t('world.soon')}</span>
      <span className="world-ghost-tag" style={{ right: '4%', top: '12%' }}><Lock size={12} aria-hidden /> {t('world.sky')} - {t('world.soon')}</span>
      <ul className="world-nodes">
        {placed.map((p) => (
          <li key={p.unit.id} style={{ left: `${p.x}%`, top: `${p.y}%` }}>
            <StopButton p={p} selected={p.unit.id === selectedId} recommended={p.unit.id === recommendedId} onSelect={() => setPicked(p.unit.id)} />
            {p.unit.id === recommendedId && (
              <motion.span className="world-guide" aria-hidden animate={{ y: [0, -6, 0] }} transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}>
                <Mascot mood="greeting" size={64} />
              </motion.span>
            )}
          </li>
        ))}
      </ul>
    </>
  )

  return (
    <section className="panel world-map" aria-labelledby="wm-h">
      <div className="card-title">
        <h2 id="wm-h"><Compass size={22} aria-hidden /> {t('world.map.title')}</h2>
        <Link className="btn btn-soft btn-sm" to="/app/learn">{t('nav.learn')}</Link>
      </div>

      {dashboard.revision.due_count > 0 && (
        <ul className="world-hud" aria-label={t('nav.revision')}>
          <li><Link className="hud-chip hud-revise" to="/app/revision"><RefreshCcw size={16} aria-hidden /> {t('world.revisionDue', { n: dashboard.revision.due_count })}</Link></li>
        </ul>
      )}

      {/* the selected stop: title, status and a way in only when the server allows it */}
      <div className={`world-inspector ${isQuest ? 'is-quest' : ''}`} aria-live="polite">
        <Mascot mood={open ? (isQuest ? 'greeting' : 'idle') : 'sleep'} size={84} float />
        <div className="grow">
          <p className="eyebrow">{isQuest ? t('world.quest') : t('world.selected')} - {regionName(sel.section)}</p>
          <h3>{sel.unit.title}</h3>
          <p className="muted small">{t(`map.status.${sel.unit.status}` as const)}{sel.unit.goal ? ` - ${sel.unit.goal}` : ''}</p>
          {isQuest && dashboard.continue_learning && (
            <ProgressBar value={dashboard.continue_learning.section_percent} label={t('dash.sectionUnits', { done: dashboard.continue_learning.section_units_completed, total: dashboard.continue_learning.section_units_total })} />
          )}
        </div>
        {open ? (
          <Link className="btn btn-go btn-lg" to={`/app/learn/unit/${sel.unit.id}`}>{t('world.enter', { unit: sel.unit.title })}</Link>
        ) : (
          <p className="world-locked small"><Lock size={16} aria-hidden /> {t('map.lockedHint')}</p>
        )}
      </div>

      {/* the world: real-time 3D when WebGL is available, otherwise the illustrated 2.5D island world */}
      <div className={`world-canvas ${use3d ? 'is-3d' : ''}`} data-renderer={use3d ? 'webgl' : 'svg'} role="group" aria-label={use3d ? t('world.3d.label') : undefined}>
        {use3d ? (
          <Guard fallback={flat} onError={() => setFailed3d(true)}>
            <Suspense fallback={<>{flatBackdrop}<p className="w3d-loading" role="status">{t('world.3d.loading')}</p></>}>
              <World3D
                sections={sections.map((s2) => ({ id: s2.id, slug: s2.slug, title: s2.title, units: s2.units.map((u) => ({ id: u.id, title: u.title, status: u.status })) }))}
                selectedId={selectedId}
                recommendedId={recommendedId}
                animate={!reduce}
                allowOrbit={!coarse}
                labelFor={(id) => { const p = placed.find((x) => x.unit.id === id); return p ? `${p.unit.title}: ${t(`map.status.${p.unit.status}` as const)}${id === recommendedId ? `. ${t('world.next')}` : ''}` : id }}
                onSelect={pick3d}
                onFail={() => setFailed3d(true)}
              />
            </Suspense>
          </Guard>
        ) : (
          flat
        )}
      </div>
      {use3d && <p className="muted small w3d-hint">{t('world.3d.hint')}</p>}

      {/* narrow: the same stops as a vertical region list */}
      <ol className="world-list">
        {sections.map((s) => (
          <li key={s.id} className="world-list-region">
            <p className="eyebrow">{regionName(s)}</p>
            <ul className="world-list-nodes">
              {placed.filter((p) => p.section.id === s.id).map((p) => (
                <li key={p.unit.id}><StopButton p={p} selected={p.unit.id === selectedId} recommended={p.unit.id === recommendedId} onSelect={() => setPicked(p.unit.id)} /></li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      <ul className="legend" aria-label={t('world.map.legend')}>
        <li><span className="dot completed" /> {t('map.preview.completed')}</li>
        <li><span className="dot current" /> {t('map.preview.current')}</li>
        <li><span className="dot available" /> {t('map.preview.available')}</li>
        <li><span className="dot locked" /> {t('map.preview.locked')}</li>
        <li><span className="dot next" /> {t('world.next')}</li>
      </ul>

      <div className="world-extras">
        <Link className="world-place" to="/app/speaking">
          <span className="world-place-icon" aria-hidden><Mic size={22} /></span>
          <span><strong>{t('world.echo')}</strong><br /><span className="small">{t('world.echo.text')}</span></span>
        </Link>
        <div className="world-place is-future">
          <span className="world-place-icon" aria-hidden><Lock size={20} /></span>
          <span><strong>{t('world.runes')}</strong> <span className="chip">{t('world.soon')}</span><br /><span className="small">{t('world.runes.text')}</span></span>
        </div>
        <div className="world-place is-future">
          <span className="world-place-icon" aria-hidden><Lock size={20} /></span>
          <span><strong>{t('world.sky')}</strong> <span className="chip">{t('world.soon')}</span><br /><span className="small">{t('world.sky.text')}</span></span>
        </div>
      </div>
      <p className="muted small">{t('world.future.text')}</p>
    </section>
  )
}

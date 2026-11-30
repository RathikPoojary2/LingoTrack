import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Check, Lock } from 'lucide-react'
import { learn } from '../../api/endpoints'
import type { SectionOut, UnitStatus, UnitSummary } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { LanguageTag } from '../../ui/flags'
import { Mascot } from '../../ui/Mascot'
import { EmptyState, ErrorState, LoadingBlock, ProgressBar } from '../../ui/primitives'
import { RegionScene, sceneForSection, unitIcon } from '../../ui/scenes'
import type { MessageKey } from '../../i18n/i18n'

const STEP = 172 // vertical distance between stops (px)
const TOP = 80

/** Zig-zag layout: x as a percentage of the trail width, y in pixels. Pure presentation. */
export function stopPosition(i: number): { x: number; y: number } {
  return { x: 50 + 24 * Math.sin(i * 1.25), y: TOP + i * STEP }
}

function trailPath(count: number): string {
  const pts = Array.from({ length: count }, (_, i) => stopPosition(i))
  return pts.reduce((d, p, i) => {
    if (i === 0) return `M${p.x} ${p.y}`
    const q = pts[i - 1]
    const my = (q.y + p.y) / 2
    return `${d} C${q.x} ${my}, ${p.x} ${my}, ${p.x} ${p.y}`
  }, '')
}

function Stop({ unit, index, current }: { unit: UnitSummary; index: number; current: boolean }) {
  const { t } = useI18n()
  const { x, y } = stopPosition(index)
  const Icon = unitIcon(unit.slug)
  const status: UnitStatus = unit.status
  const label = `${unit.title}: ${t(`map.status.${status}` as const)}`
  const inner = (
    <>
      <span className={`portal portal-${status}`} aria-hidden>
        <span className="portal-ring" />
        {status === 'completed' ? <Check size={34} strokeWidth={3.5} /> : status === 'locked' ? <Lock size={28} /> : <Icon size={34} />}
      </span>
      <span className="stop-label">
        <strong>{unit.title}</strong>
        <span className="small">{t(`map.status.${status}` as const)}</span>
      </span>
    </>
  )
  return (
    <motion.li
      className="stop"
      style={{ left: `${x}%`, top: y }}
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 20, delay: Math.min(index * 0.06, 0.4) }}
    >
      {status === 'locked' ? (
        <span className="stop-link is-locked" role="img" aria-label={`${label}. ${t('map.lockedHint')}`}>{inner}</span>
      ) : (
        <Link className="stop-link" to={`/app/learn/unit/${unit.id}`} aria-label={label}>{inner}</Link>
      )}
      {current && <span className="stop-mascot" aria-hidden><Mascot mood="celebrate" size={70} float /></span>}
    </motion.li>
  )
}

function Region({ section, index, currentUnitId }: { section: SectionOut; index: number; currentUnitId: string | undefined }) {
  const { t } = useI18n()
  const done = section.units.filter((u) => u.status === 'completed').length
  const scene = sceneForSection(section.slug)
  const nameKey: Partial<Record<typeof scene, MessageKey>> = { woods: 'world.woods', library: 'world.library', village: 'world.village', portal: 'world.portal' }
  const height = TOP + (section.units.length - 1) * STEP + 150
  return (
    <section className="region" aria-labelledby={`s-${section.id}`}>
      <div className="region-banner">
        <RegionScene kind={scene} />
        <div className="region-banner-text">
          <p className="eyebrow">{t('map.regionOf', { n: index + 1 })}{nameKey[scene] ? ` - ${t(nameKey[scene] as MessageKey)}` : ''}</p>
          <h2 id={`s-${section.id}`}>{section.title}</h2>
          {section.goal && <p>{section.goal}</p>}
          <span className="chip chip-gold">{t('map.units', { done, total: section.units.length })}</span>
        </div>
      </div>
      <ol className="trail" style={{ height }} aria-label={section.title}>
        <svg className="trail-svg" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden focusable="false">
          <path d={trailPath(section.units.length)} className="trail-base" vectorEffect="non-scaling-stroke" />
          <path d={trailPath(section.units.length)} className="trail-dash" vectorEffect="non-scaling-stroke" />
        </svg>
        {section.units.map((u, i) => <Stop key={u.id} unit={u} index={i} current={u.id === currentUnitId} />)}
      </ol>
    </section>
  )
}

export default function LearnPath() {
  const { t } = useI18n()
  const courses = useQuery({ queryKey: ['courses'], queryFn: learn.courses })
  const courseId = courses.data?.[0]?.id
  const course = useQuery({ queryKey: ['course', courseId], queryFn: () => learn.course(courseId as string), enabled: !!courseId })
  const progress = useQuery({ queryKey: ['progress'], queryFn: () => learn.progress() })

  if (courses.isPending || (courseId && course.isPending)) return <LoadingBlock rows={4} label={t('map.loading')} />
  if (courses.isError) return <ErrorState error={courses.error} onRetry={() => void courses.refetch()} />
  if (!courseId) return <EmptyState title={t('map.noCourse')}>{t('map.noCourse.text')}</EmptyState>
  if (course.isError) return <ErrorState error={course.error} onRetry={() => void course.refetch()} />
  if (!course.data) return <LoadingBlock rows={4} label={t('map.loading')} />

  const p = progress.data?.courses.find((c) => c.course_id === courseId)
  // The mascot stands on the first unit that is open but not finished: the next place to go.
  const all = course.data.sections.flatMap((s) => s.units)
  const currentUnitId = (all.find((u) => u.status === 'in_progress') ?? all.find((u) => u.status === 'available'))?.id

  const nextUnit = all.find((u) => u.id === currentUnitId)
  return (
    <div className="stack">
      <section className="panel path-head">
        <div>
          <p className="eyebrow"><LanguageTag code={course.data.language.code} name={course.data.language.name} /> - {course.data.level}</p>
          <h1>{course.data.title}</h1>
          {course.data.description && <p className="muted">{course.data.description}</p>}
        </div>
        {p && (
          <div className="path-progress">
            <strong>{t('map.units', { done: p.units_completed, total: p.units_total })}</strong>
            <ProgressBar value={p.percent_complete} label={t('map.learningPath')} />
          </div>
        )}
      </section>
      <section className="panel next-stop" aria-label={t('learn.next')}>
        <Mascot mood={nextUnit ? 'greeting' : 'sleep'} size={92} float />
        <div className="grow">
          <p className="eyebrow">{t('learn.next')}</p>
          {nextUnit ? <h2>{nextUnit.title}</h2> : <p>{t('learn.nextNone')}</p>}
        </div>
        {nextUnit && <Link className="btn btn-go btn-lg" to={`/app/learn/unit/${nextUnit.id}`}>{t('learn.nextGo', { unit: nextUnit.title })}</Link>}
      </section>
      {course.data.sections.map((section, i) => <Region key={section.id} section={section} index={i} currentUnitId={currentUnitId} />)}
    </div>
  )
}

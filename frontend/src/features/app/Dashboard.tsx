import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Flame, Lock, Play, RefreshCcw, Star, Target, Trophy, Zap } from 'lucide-react'
import { dashboard } from '../../api/endpoints'
import type { DashboardOut } from '../../api/types'
import { useOptionalAuthUser } from '../../auth/auth'
import { useI18n } from '../../i18n/i18n'
import { Mascot } from '../../ui/Mascot'
import { AnimatedNumber, EmptyState, ProgressBar, QueryView } from '../../ui/primitives'
import { hasResumableLessonProgress, useSyncedLessonCheckpoint } from '../learn/lessonCheckpoint'
import { AchievementIcon } from './AchievementIcon'
import { WorldMap } from './WorldMap'
import { LanguageTag } from '../../ui/flags'

export default function Dashboard() {
  const q = useQuery({ queryKey: ['dashboard'], queryFn: dashboard.get })
  return <QueryView query={q} rows={5}>{(d) => <DashboardView d={d} />}</QueryView>
}

function DashboardView({ d }: { d: DashboardOut }) {
  const { t } = useI18n()
  const user = useOptionalAuthUser()
  const { stats } = d
  const goalPct = stats.daily_goal.target_xp ? (stats.daily_goal.earned_today_xp / stats.daily_goal.target_xp) * 100 : 0
  const first = d.welcome.name.split(' ')[0]
  const streakLine = stats.streak.active_today ? t('dash.streak.safe') : stats.streak.current > 0 ? t('dash.streak.keep') : t('dash.streak.start')
  const resumeCp = useSyncedLessonCheckpoint({
    userId: user?.id,
    languageCode: d.welcome.learning_language.code,
    unitId: d.continue_learning?.unit_id,
    enabled: Boolean(user?.id && d.continue_learning?.unit_id),
  })
  const canResumeLesson = hasResumableLessonProgress(resumeCp)
  const resumeStageLabel = canResumeLesson && resumeCp ? t(`lesson.stage.${resumeCp.step}` as const) : null

  return (
    <div className="stack dash-root">
      <motion.section className="panel hero-panel dash-hero" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <div className="hero-panel-body">
          <Mascot mood={stats.daily_goal.met ? 'celebrate' : 'idle'} size={128} float />
          <div className="hero-panel-copy">
            <p className="eyebrow"><LanguageTag code={d.welcome.learning_language.code} name={d.welcome.learning_language.name} /> - {d.welcome.level}</p>
            <h1>{t('dash.hello', { name: first })}</h1>
            <p className="lead">
              {resumeStageLabel
                ? t('dash.resumeAt', { stage: resumeStageLabel })
                : stats.daily_goal.met ? t('dash.goalMet') : t('dash.goalOpen')}
            </p>
            {d.continue_learning ? (
              <Link
                className="btn btn-go btn-lg"
                to={canResumeLesson ? `/app/learn/unit/${d.continue_learning.unit_id}/lesson` : `/app/learn/unit/${d.continue_learning.unit_id}`}
              >
                <Play size={20} aria-hidden /> {t('action.continue_learning')}
              </Link>
            ) : (
              <Link className="btn btn-go btn-lg" to="/app/learn">{t('dash.openPath')}</Link>
            )}
          </div>
        </div>
      </motion.section>

      <div className="dash-world">
        <WorldMap dashboard={d} />
      </div>

      <section className="grid-3 dash-stats" aria-label={t('dash.stats')}>
        <article className="card stat">
          <Zap className="stat-icon gold" aria-hidden />
          <p className="stat-num"><AnimatedNumber value={stats.xp_total} /></p>
          <p className="muted stat-label">{t('dash.xp')}</p>
        </article>
        <article className="card stat">
          <Flame className="stat-icon coral" aria-hidden />
          <p className="stat-num"><AnimatedNumber value={stats.streak.current} /> <span className="stat-unit">{t('dash.dayUnit', { n: stats.streak.current })}</span></p>
          <p className="muted stat-label">{t('dash.streak')} <span className="stat-extra">- {t('dash.best', { n: stats.streak.longest })}</span></p>
          <p className="small stat-sub">{streakLine}</p>
        </article>
        <article className="card stat">
          <Target className="stat-icon green" aria-hidden />
          <p className="stat-num"><AnimatedNumber value={stats.daily_goal.earned_today_xp} /> / {stats.daily_goal.target_xp} <span className="stat-unit">XP</span></p>
          <ProgressBar value={goalPct} label={t('dash.goal')} tone="gold" />
          <p className="muted small stat-sub">{stats.daily_goal.met ? t('dash.goal.met') : t('dash.goal.left', { n: Math.max(0, stats.daily_goal.target_xp - stats.daily_goal.earned_today_xp) })}</p>
        </article>
      </section>

      <div className="grid-2 dash-lower">
        <section className="panel" aria-labelledby="cl-h">
          <h2 id="cl-h">{t('dash.adventure')}</h2>
          {d.continue_learning ? (
            <>
              <p><strong>{d.continue_learning.unit_title}</strong> <span className="muted">{t('dash.in', { section: d.continue_learning.section_title })}</span></p>
              <ProgressBar value={d.continue_learning.section_percent} label={t('dash.sectionUnits', { done: d.continue_learning.section_units_completed, total: d.continue_learning.section_units_total })} />
              <p className="muted small">{t('dash.sectionUnits', { done: d.continue_learning.section_units_completed, total: d.continue_learning.section_units_total })}</p>
            </>
          ) : (
            <p className="muted">{t('dash.allDone')}</p>
          )}
          <p className="muted small">{t('dash.course', { done: stats.course_progress.units_completed, total: stats.course_progress.units_total, percent: stats.course_progress.percent })}</p>
          <ol className="mini-path" aria-label={t('dash.nextUnits')}>
            {d.path_preview.map((u) => (
              <li key={u.unit_id} className={`mini-node s-${u.status}`}>
                {u.is_locked ? <Lock size={16} aria-hidden /> : <Star size={16} aria-hidden />}
                {u.is_locked ? <span>{u.title}</span> : <Link to={`/app/learn/unit/${u.unit_id}`}>{u.title}</Link>}
                <span className="small muted">{t(`map.status.${(u.status === 'in_progress' || u.status === 'completed' || u.status === 'available' ? u.status : 'locked') as 'locked'}` as const)}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="panel revision-panel" aria-labelledby="rev-h">
          <h2 id="rev-h"><RefreshCcw size={22} aria-hidden /> {t('nav.revision')}</h2>
          {d.revision.due_count > 0 ? (
            <>
              <p className="lead">{t('dash.revision.ready', { n: d.revision.due_count })}{d.revision.needs_review_count > 0 && <>, {t('dash.revision.review', { n: d.revision.needs_review_count })}</>}.</p>
              <Link className="btn btn-gold" to="/app/revision">{t('action.start_revision')}</Link>
            </>
          ) : (
            <EmptyState title={t('dash.revision.none')} mood="idle">{t('dash.revision.none.text')}</EmptyState>
          )}
        </section>
      </div>

      <section className="panel" aria-labelledby="ach-h">
        <div className="card-title">
          <h2 id="ach-h"><Trophy size={22} aria-hidden /> {t('nav.achievements')}</h2>
          <Link to="/app/achievements">{d.achievements.earned_count} / {d.achievements.total_count}</Link>
        </div>
        {d.achievements.recent.length > 0 && (
          <ul className="badge-row" aria-label={t('dash.achievements.recent')}>
            {d.achievements.recent.map((a) => (
              <li key={a.code}><AchievementIcon name={a.icon} earned /> <span>{a.name}</span></li>
            ))}
          </ul>
        )}
        {d.achievements.next ? (
          <div className="next-ach">
            <p>{t('dash.achievements.next', { name: d.achievements.next.name, current: d.achievements.next.current, threshold: d.achievements.next.threshold })}</p>
            <ProgressBar value={d.achievements.next.percent} label={d.achievements.next.name} tone="gold" />
          </div>
        ) : (
          d.achievements.recent.length === 0 && <p className="muted">{t('dash.achievements.first')}</p>
        )}
      </section>
    </div>
  )
}

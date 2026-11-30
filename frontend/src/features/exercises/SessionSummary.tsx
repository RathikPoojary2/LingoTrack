import type { ReactNode } from 'react'
import { motion } from 'motion/react'
import { Award } from 'lucide-react'
import { useI18n } from '../../i18n/i18n'
import { Mascot } from '../../ui/Mascot'
import { AnimatedNumber, Confetti } from '../../ui/primitives'
import type { RunnerSummary } from './QuestionRunner'
import { AchievementReveal } from '../app/AchievementReveal'
import { useNewAchievements } from '../app/achievementWatch'

export function SessionSummary({ summary, title, children }: { summary: RunnerSummary; title: string; children: ReactNode }) {
  const { t } = useI18n()
  const { fresh, dismiss } = useNewAchievements(true)
  const good = summary.total > 0 && summary.correct / summary.total >= 0.6
  return (
    <motion.section className="panel reward-panel" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
      {good && <Confetti />}
      <Mascot mood={good ? 'celebrate' : 'idle'} size={150} float />
      <h1 className="lesson-title">{title}</h1>
      <p className="score-big"><AnimatedNumber value={summary.correct} /> / {summary.total}</p>
      <p className="lead">{good ? t('ex.summary.good') : t('ex.summary.ok')}</p>
      {summary.xp > 0 && <span className="chip chip-gold"><Award size={16} aria-hidden /> +{summary.xp} XP</span>}
      <div className="step-actions">{children}</div>
      {fresh.length > 0 && <AchievementReveal items={fresh} xp={summary.xp} onDone={dismiss} />}
    </motion.section>
  )
}

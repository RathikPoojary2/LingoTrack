import { Showcase3D } from '../../ui/three/Showcase3D'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Play } from 'lucide-react'
import { revision } from '../../api/endpoints'
import type { MasteryStatus, QuestionOut, RevisionOut } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { registerActiveSessionGuard, registerBackInterceptor } from '../../platform/nativeLifecycle'
import { QuestionRunner, type RunnerSummary } from '../exercises/QuestionRunner'
import { SessionSummary } from '../exercises/SessionSummary'
import { AnimatedNumber, EmptyState, ProgressBar, QueryView, WorldHead } from '../../ui/primitives'
import { useLearningLanguage } from '../shared/useLearningLanguage'

export function StatusChip({ status }: { status: MasteryStatus }) {
  const { t } = useI18n()
  const cls = status === 'mastered' ? 'chip-green' : status === 'needs_review' ? 'chip-coral' : 'chip-gold'
  return <span className={`chip ${cls}`}>{t(`status.${status}` as const)}</span>
}

export default function Revision() {
  const { t } = useI18n()
  const q = useQuery({ queryKey: ['revision'], queryFn: revision.get })
  const [session, setSession] = useState<QuestionOut[] | null>(null)
  const [summary, setSummary] = useState<RunnerSummary | null>(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (!session || summary) return
    return registerActiveSessionGuard(() => ({
      title: t('native.leave.title'),
      message: t('native.leave.revision'),
      confirmLabel: t('native.leave.confirm'),
      cancelLabel: t('native.leave.stay'),
      onConfirmLeave: () => setSession(null),
    }))
  }, [session, summary, t])

  useEffect(() => {
    if (!summary) return
    return registerBackInterceptor(() => {
      setSummary(null)
      setSession(null)
      void q.refetch()
      return true
    })
  }, [summary, q])

  if (session && !summary) {
    return (
      <div className="container lesson-wrap">
        <QuestionRunner title={t('revision.title')} questions={session} onExit={() => setSession(null)} onFinish={setSummary} finishLabel={t('practice.finish')} />
      </div>
    )
  }
  if (summary) {
    return (
      <div className="container lesson-wrap">
        <SessionSummary summary={summary} title={t('revision.complete')}>
          <button type="button" className="btn btn-go" onClick={() => { setSummary(null); setSession(null); void q.refetch() }}>{t('revision.backTo')}</button>
          <button type="button" className="btn btn-soft" onClick={() => navigate('/app/vocabulary')}>{t('revision.seeWords')}</button>
        </SessionSummary>
      </div>
    )
  }
  return (
    <div className="stack">
      <WorldHead kind="library" aside={<Showcase3D kind="gem" color="#73d6a1" label={t('show.gem')} />}>
        <h1>{t('revision.title')}</h1>
        <p className="lead">{t('revision.lead')}</p>
      </WorldHead>
      <QueryView query={q}>{(d) => <RevisionView d={d} onStart={() => setSession(d.questions)} />}</QueryView>
    </div>
  )
}

function RevisionView({ d, onStart }: { d: RevisionOut; onStart: () => void }) {
  const { t } = useI18n()
  const lang = useLearningLanguage()
  const s = d.summary
  if (s.total_words === 0) {
    return (
      <EmptyState title={t('revision.empty')} action={<Link className="btn btn-go" to="/app/learn">{t('revision.startUnit')}</Link>}>
        {t('revision.empty.text')}
      </EmptyState>
    )
  }
  const masteredPct = s.total_words ? (s.mastered / s.total_words) * 100 : 0
  return (
    <>
      <section className="grid-3" aria-label={t('revision.mastery')}>
        <div className="card stat"><p className="stat-num"><AnimatedNumber value={s.needs_review} /></p><span className="chip chip-coral">{t('status.needs_review')}</span></div>
        <div className="card stat"><p className="stat-num"><AnimatedNumber value={s.learning} /></p><span className="chip chip-gold">{t('status.learning')}</span></div>
        <div className="card stat"><p className="stat-num"><AnimatedNumber value={s.mastered} /></p><span className="chip chip-green">{t('status.mastered')}</span></div>
      </section>
      <section className="panel">
        <ProgressBar value={masteredPct} label={t('revision.mastery')} />
        {d.questions.length > 0 ? (
          <div className="row between revision-start">
            <div>
              <h2>{t('revision.due', { n: s.due_count })}</h2>
              <p className="muted">{t('revision.ready', { n: d.questions.length })}</p>
            </div>
            <button type="button" className="btn btn-go btn-lg" onClick={onStart}><Play size={20} aria-hidden /> {t('action.start_revision')}</button>
          </div>
        ) : (
          <EmptyState title={t('revision.nothingDue')} mood="idle">{t('revision.nothingDue.text')}</EmptyState>
        )}
      </section>
      <section className="panel" aria-labelledby="rw-h">
        <h2 id="rw-h">{t('revision.words')}</h2>
        <ul className="collect">
          {d.words.map((w, i) => (
            <motion.li key={w.id} className={`collect-card is-${w.status}`} initial={{ opacity: 0, y: 12, rotate: -2 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ delay: Math.min(i * 0.03, 0.5) }}>
              <strong lang={lang}>{w.word}</strong>
              <StatusChip status={w.status} />
            </motion.li>
          ))}
        </ul>
      </section>
    </>
  )
}

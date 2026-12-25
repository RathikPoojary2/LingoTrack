import { Showcase3D } from '../../ui/three/Showcase3D'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Play } from 'lucide-react'
import { revision } from '../../api/endpoints'
import type { MasteryStatus, QuestionOut, RevisionOut } from '../../api/types'
import { useOptionalAuthUser } from '../../auth/auth'
import { useI18n } from '../../i18n/i18n'
import { registerActiveSessionGuard, registerBackInterceptor } from '../../platform/nativeLifecycle'
import { QuestionRunner, type RunnerSummary } from '../exercises/QuestionRunner'
import { SessionSummary } from '../exercises/SessionSummary'
import {
  clearRevisionCheckpoint,
  readRevisionCheckpoint,
  writeRevisionCheckpoint,
  type RunnerCheckpoint,
} from '../learn/lessonCheckpoint'
import { AnimatedNumber, EmptyState, ProgressBar, QueryView, WorldHead } from '../../ui/primitives'
import { useLearningLanguage } from '../shared/useLearningLanguage'

export function StatusChip({ status }: { status: MasteryStatus }) {
  const { t } = useI18n()
  const cls = status === 'mastered' ? 'chip-green' : status === 'needs_review' ? 'chip-coral' : 'chip-gold'
  return <span className={`chip ${cls}`}>{t(`status.${status}` as const)}</span>
}

export default function Revision() {
  const { t } = useI18n()
  const user = useOptionalAuthUser()
  const languageCode = useLearningLanguage()
  const q = useQuery({ queryKey: ['revision'], queryFn: revision.get })
  const [session, setSession] = useState<QuestionOut[] | null>(null)
  const [initialRunnerCp, setInitialRunnerCp] = useState<RunnerCheckpoint | null>(null)
  const [summary, setSummary] = useState<RunnerSummary | null>(null)
  const navigate = useNavigate()

  // Restore an interrupted revision session once due questions arrive from the server.
  useEffect(() => {
    if (session || summary || !user?.id || !q.data?.questions.length) return
    const saved = readRevisionCheckpoint({ userId: user.id, languageCode })
    if (!saved) return
    const qMap = new Map(q.data.questions.map((item) => [item.id, item]))
    const matched = saved.questionIds.map((id) => qMap.get(id)).filter((item): item is QuestionOut => !!item)
    if (matched.length > 0) {
      setInitialRunnerCp(saved.runner)
      setSession(matched)
    } else {
      clearRevisionCheckpoint({ userId: user.id, languageCode })
    }
  }, [session, summary, user?.id, languageCode, q.data])

  useEffect(() => {
    if (!session || summary) return
    return registerActiveSessionGuard(() => ({
      title: t('native.leave.title'),
      message: t('native.leave.revision'),
      confirmLabel: t('native.leave.confirm'),
      cancelLabel: t('native.leave.stay'),
      onConfirmLeave: () => {
        clearRevisionCheckpoint({ userId: user?.id, languageCode })
        setInitialRunnerCp(null)
        setSession(null)
      },
    }))
  }, [session, summary, t, user?.id, languageCode])

  useEffect(() => {
    if (!summary) return
    return registerBackInterceptor(() => {
      clearRevisionCheckpoint({ userId: user?.id, languageCode })
      setInitialRunnerCp(null)
      setSummary(null)
      setSession(null)
      void q.refetch()
      return true
    })
  }, [summary, q, user?.id, languageCode])

  if (session && !summary) {
    return (
      <div className="container lesson-wrap">
        <QuestionRunner
          title={t('revision.title')}
          questions={session}
          initialCheckpoint={initialRunnerCp}
          onCheckpointChange={(runner) => {
            if (!user?.id) return
            writeRevisionCheckpoint({
              version: 1,
              userId: user.id,
              languageCode,
              questionIds: session.map((item) => item.id),
              runner,
              updatedAt: Date.now(),
            })
          }}
          onExit={() => {
            clearRevisionCheckpoint({ userId: user?.id, languageCode })
            setInitialRunnerCp(null)
            setSession(null)
          }}
          onFinish={(s) => {
            clearRevisionCheckpoint({ userId: user?.id, languageCode })
            setInitialRunnerCp(null)
            setSummary(s)
          }}
          finishLabel={t('practice.finish')}
        />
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

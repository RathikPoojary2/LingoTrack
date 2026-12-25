import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { BookText, Languages, Layers, Mic, PenLine, type LucideIcon } from 'lucide-react'
import { practice } from '../../api/endpoints'
import type { PracticeCategoryKey } from '../../api/types'
import { useOptionalAuthUser } from '../../auth/auth'
import { useI18n, type MessageKey } from '../../i18n/i18n'
import { registerActiveSessionGuard } from '../../platform/nativeLifecycle'
import { QuestionRunner, type RunnerSummary } from '../exercises/QuestionRunner'
import { SessionSummary } from '../exercises/SessionSummary'
import {
  clearPracticeCheckpoint,
  readPracticeCheckpoint,
  writePracticeCheckpoint,
} from '../learn/lessonCheckpoint'
import { useLearningLanguage } from '../shared/useLearningLanguage'
import { EmptyState, ErrorState, LoadingBlock, QueryView, WorldHead } from '../../ui/primitives'

const META: Record<PracticeCategoryKey, { title: MessageKey; blurb: MessageKey; icon: LucideIcon; hue: string }> = {
  mixed: { title: 'practice.mixed', blurb: 'practice.mixed.text', icon: Layers, hue: 'violet' },
  vocabulary: { title: 'practice.vocabulary', blurb: 'practice.vocabulary.text', icon: BookText, hue: 'teal' },
  translation: { title: 'practice.translation', blurb: 'practice.translation.text', icon: Languages, hue: 'gold' },
  grammar: { title: 'practice.grammar', blurb: 'practice.grammar.text', icon: PenLine, hue: 'pink' },
  speaking: { title: 'practice.speaking', blurb: 'practice.speaking.text', icon: Mic, hue: 'violet' },
}

export function PracticeIndex() {
  const { t } = useI18n()
  const q = useQuery({ queryKey: ['practice', 'index'], queryFn: practice.index })
  return (
    <div className="stack">
      <WorldHead kind="portal">
        <h1>{t('practice.title')}</h1>
        <p className="lead">{t('practice.lead')}</p>
      </WorldHead>
      <QueryView query={q}>
        {(data) => (
          <div className="grid-3">
            {data.categories.map((c, i) => {
              const m = META[c.key]
              const Icon = m.icon
              const speaking = c.key === 'speaking'
              const available = speaking ? c.available === true : c.available_count > 0
              const body = (
                <>
                  <span className={`cat-icon hue-${m.hue}`} aria-hidden><Icon size={32} /></span>
                  <h2>{t(m.title)}</h2>
                  <p className="muted">{t(m.blurb)}</p>
                  <span className={`chip ${available ? 'chip-green' : ''}`}>
                    {speaking ? (available ? t('practice.available') : t('practice.soon')) : available ? t('practice.questions', { n: c.available_count }) : t('practice.none')}
                  </span>
                </>
              )
              return (
                <motion.div key={c.key} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
                  {available ? (
                    <Link className="card cat-card" to={speaking ? '/app/speaking' : `/app/practice/${c.key}`}>{body}</Link>
                  ) : (
                    <div className="card cat-card is-off" aria-disabled="true">{body}</div>
                  )}
                </motion.div>
              )
            })}
          </div>
        )}
      </QueryView>
    </div>
  )
}

export function PracticeRun() {
  const { t } = useI18n()
  const user = useOptionalAuthUser()
  const languageCode = useLearningLanguage()
  const { category = 'mixed' } = useParams()
  const navigate = useNavigate()
  const [round, setRound] = useState(0)
  const [summary, setSummary] = useState<RunnerSummary | null>(null)
  const [restoredCp, setRestoredCp] = useState(() =>
    round === 0 ? readPracticeCheckpoint({ userId: user?.id, languageCode, category }) : null,
  )
  // Always fetch a fresh set unless resuming an active interrupted Practice session for the same user/language/category.
  const q = useQuery({
    queryKey: ['practice', 'set', category, round],
    queryFn: () => practice.set(category),
    enabled: !restoredCp,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
  const questions = restoredCp ? restoredCp.questions : (q.data?.questions ?? [])
  const meta = META[category as PracticeCategoryKey]
  const title = meta ? t(meta.title) : t('practice.title')
  const hasQuestions = (!!restoredCp || (!q.isPending && !q.isError)) && questions.length > 0

  useEffect(() => {
    if (!hasQuestions || summary) return
    return registerActiveSessionGuard(() => ({
      title: t('native.leave.title'),
      message: t('native.leave.practice'),
      confirmLabel: t('native.leave.confirm'),
      cancelLabel: t('native.leave.stay'),
      onConfirmLeave: () => {
        clearPracticeCheckpoint({ userId: user?.id, languageCode, category })
        navigate('/app/practice', { replace: true })
      },
    }))
  }, [hasQuestions, summary, navigate, t, user?.id, languageCode, category])

  if (!restoredCp && q.isPending) return <div className="container lesson-wrap"><LoadingBlock rows={3} label={t('practice.getting')} /></div>
  if (!restoredCp && q.isError) return <div className="container lesson-wrap"><ErrorState error={q.error} onRetry={() => void q.refetch()} /></div>
  if (!questions.length) {
    return (
      <div className="container lesson-wrap">
        <EmptyState title={t('practice.empty')} action={<Link className="btn btn-soft" to="/app/practice">{t('practice.chooseOther')}</Link>}>
          {t('practice.empty.text', { title })}
        </EmptyState>
      </div>
    )
  }
  if (summary) {
    return (
      <div className="container lesson-wrap">
        <SessionSummary summary={summary} title={t('practice.complete')}>
          <button
            type="button"
            className="btn btn-go"
            onClick={() => {
              clearPracticeCheckpoint({ userId: user?.id, languageCode, category })
              setRestoredCp(null)
              setSummary(null)
              setRound((r) => r + 1)
            }}
          >
            {t('practice.another')}
          </button>
          <Link className="btn btn-soft" to="/app/practice">{t('practice.allTopics')}</Link>
        </SessionSummary>
      </div>
    )
  }
  return (
    <div className="container lesson-wrap">
      <QuestionRunner
        title={t('practice.sessionTitle', { title })}
        questions={questions}
        initialCheckpoint={restoredCp?.runner ?? null}
        onCheckpointChange={(runner) => {
          if (!user?.id) return
          writePracticeCheckpoint({
            version: 1,
            userId: user.id,
            languageCode,
            category,
            questions,
            runner,
            updatedAt: Date.now(),
          })
        }}
        onExit={() => {
          clearPracticeCheckpoint({ userId: user?.id, languageCode, category })
          navigate('/app/practice')
        }}
        onFinish={(s) => {
          clearPracticeCheckpoint({ userId: user?.id, languageCode, category })
          setSummary(s)
        }}
        finishLabel={t('practice.finish')}
      />
    </div>
  )
}

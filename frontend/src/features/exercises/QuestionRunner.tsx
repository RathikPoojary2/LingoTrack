import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { ArrowRight, Check, RotateCcw, X } from 'lucide-react'
import { learn } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import type { AnswerPayload, AnswerResult, QuestionOut } from '../../api/types'
import { useI18n, type MessageKey } from '../../i18n/i18n'
import { RegionScene, type SceneKind } from '../../ui/scenes'
import { useSound } from '../../sound/sound'
import { Mascot, type MascotMood } from '../../ui/Mascot'
import { SoundToggle } from '../../ui/SoundToggle'
import { Confetti, ProgressBar, XpPop } from '../../ui/primitives'
import { QuestionInput } from './QuestionInput'
import { isAnswerReady } from './helpers'

export const newId = () => crypto.randomUUID()

/** Learning data changes after an answer, so the cached dashboard, revision, vocabulary and achievements are stale. */
export function useRefreshLearningData() {
  const qc = useQueryClient()
  return () => {
    // The practice question set itself is NOT invalidated: the running session must keep its questions.
    for (const key of [['dashboard'], ['revision'], ['vocabulary'], ['achievements'], ['progress'], ['course'], ['unit'], ['practice', 'index']]) {
      void qc.invalidateQueries({ queryKey: key })
    }
  }
}

export interface RunnerSummary {
  total: number
  correct: number
  xp: number
}

interface Props {
  questions: QuestionOut[]
  onFinish: (summary: RunnerSummary) => void
  onExit: () => void
  /** Shown above the question, for example "Practice - Vocabulary". */
  title: string
  finishLabel?: string
}

type Phase = 'answering' | 'checking' | 'feedback'

/**
 * Runs a list of non-challenge questions one at a time: build an answer, Check Answer (the server marks it),
 * see animated feedback, Try Again or Continue. Used by the lesson player, Practice and Revision.
 * XP shown is only what the server returned for that submission.
 */
const ACTIVITY: Record<QuestionOut['type'], { kind: SceneKind; label: MessageKey }> = {
  multiple_choice: { kind: 'woods', label: 'activity.choose' },
  image_selection: { kind: 'woods', label: 'activity.choose' },
  listening: { kind: 'caverns', label: 'world.echo' },
  drag_drop: { kind: 'workshop', label: 'world.runes' },
  sentence_ordering: { kind: 'workshop', label: 'world.runes' },
  fill_blank: { kind: 'workshop', label: 'world.runes' },
  matching: { kind: 'library', label: 'world.library' },
}

export function QuestionRunner({ questions, onFinish, onExit, title, finishLabel }: Props) {
  const { t } = useI18n()
  const { play } = useSound()
  const refresh = useRefreshLearningData()
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState<AnswerPayload | null>(null)
  const [phase, setPhase] = useState<Phase>('answering')
  const [result, setResult] = useState<AnswerResult | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [xpEarned, setXpEarned] = useState(0)
  const [popKey, setPopKey] = useState(0)
  const [attempts, setAttempts] = useState(0)
  // Options the server has already judged wrong for the current single-choice question: ruled out on retry.
  const [eliminated, setEliminated] = useState<ReadonlySet<string>>(new Set())
  const submissionId = useRef(newId())
  // Questions answered correctly at least once this session. A ref (not state updater work) so StrictMode's double
  // invocation of updaters can never miscount.
  const correctIds = useRef<Set<string>>(new Set())

  const question = questions[index]
  const last = index === questions.length - 1
  const ready = useMemo(() => isAnswerReady(question, answer), [question, answer])

  useEffect(() => {
    // New question: fresh answer, fresh idempotency key.
    setAnswer(null)
    setPhase('answering')
    setResult(null)
    setError(null)
    setAttempts(0)
    setEliminated(new Set())
    submissionId.current = newId()
  }, [index])

  const check = async () => {
    if (!answer || phase === 'checking') return
    setPhase('checking')
    setError(null)
    try {
      const res = await learn.answer(question.id, submissionId.current, answer)
      setResult(res)
      setPhase('feedback')
      if (res.result === 'correct') correctIds.current.add(question.id)
      setXpEarned((x) => x + res.xp_awarded)
      if (res.result === 'correct') {
        play('correct')
        if (res.xp_awarded > 0) {
          setPopKey((k) => k + 1)
          setTimeout(() => play('xp'), 220)
        }
      } else {
        play('wrong')
        if (answer.option_id) setEliminated((s) => new Set(s).add(answer.option_id as string))
      }
      refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, t('error.generic')))
      setPhase('answering') // keep the same submission id: retrying is idempotent on the server
    }
  }

  const tryAgain = () => {
    setAnswer(null)
    setPhase('answering')
    setResult(null)
    setAttempts((n) => n + 1)
    submissionId.current = newId()
  }

  const next = () => {
    if (last) onFinish({ total: questions.length, correct: correctIds.current.size, xp: xpEarned })
    else setIndex((i) => i + 1)
  }

  const correct = phase === 'feedback' && result?.result === 'correct'
  const wrong = phase === 'feedback' && result?.result === 'incorrect'
  const mood: MascotMood = correct ? 'correct' : wrong ? 'incorrect' : phase === 'checking' ? 'thinking' : 'idle'

  return (
    <div className="runner">
      <header className="runner-top">
        <button type="button" className="icon-btn" onClick={onExit} aria-label={t('ex.leaveQuestion')}>
          <X size={22} aria-hidden />
        </button>
        <ProgressBar
          value={((index + (correct ? 1 : 0)) / questions.length) * 100}
          label={t('ex.sessionAria', { title, n: index + 1, total: questions.length })}
        />
        <SoundToggle />
      </header>
      <div className="runner-meta">
        <p className="eyebrow">{t('ex.sessionTitle', { title, n: index + 1, total: questions.length })}</p>
        <Mascot mood={mood} size={64} />
      </div>

      <div className="activity-strip" aria-hidden={false}>
        <RegionScene kind={ACTIVITY[question.type].kind} className="activity-scene" />
        <span className="activity-name">{t(ACTIVITY[question.type].label)}</span>
      </div>

      <motion.div
        key={`${question.id}-${attempts}`}
        className="paper-stage card"
        initial={{ opacity: 0, x: 24 }}
        animate={wrong ? { opacity: 1, x: [0, -10, 10, -6, 6, 0] } : { opacity: 1, x: 0 }}
        transition={{ duration: wrong ? 0.4 : 0.25 }}
      >
        <QuestionInput
          question={question}
          answer={answer}
          onAnswer={setAnswer}
          disabled={phase !== 'answering'}
          eliminated={eliminated}
          outcome={phase === 'feedback' ? (result?.result ?? null) : null}
        />
      </motion.div>

      {error && (
        <div className="notice notice-error" role="alert">
          <span>{error.status === 429 ? t('ex.serverBusy') : error.message}</span>
        </div>
      )}

      <footer className={`runner-bar ${correct ? 'is-correct' : ''} ${wrong ? 'is-wrong' : ''}`} aria-live="polite">
        {phase === 'feedback' && result ? (
          <div className="feedback">
            <Mascot mood={correct ? 'correct' : 'incorrect'} size={72} />
            <div className="feedback-text">
              <strong>{correct ? t('feedback.excellent') : t('feedback.almost')}</strong>
              {result.explanation && <span>{result.explanation}</span>}
              {correct && result.xp_awarded > 0 && <span className="chip chip-gold">+{result.xp_awarded} XP</span>}
            </div>
            <XpPop amount={correct ? result.xp_awarded : 0} trigger={popKey} />
            <div className="feedback-actions">
              {wrong && (
                <button type="button" className="btn btn-soft" onClick={tryAgain}>
                  <RotateCcw size={18} aria-hidden /> {t('action.try_again')}
                </button>
              )}
              <button type="button" className={`btn ${correct ? 'btn-go' : 'btn-ghost'}`} onClick={next}>
                {last ? (finishLabel ?? t('action.complete')) : t('action.continue')} <ArrowRight size={18} aria-hidden />
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-go btn-lg btn-block runner-check" disabled={!ready || phase === 'checking'} onClick={() => void check()}>
            <Check size={22} aria-hidden /> {phase === 'checking' ? t('ex.checking') : t('action.check_answer')}
          </button>
        )}
      </footer>
      {correct && <Confetti count={14} />}
    </div>
  )
}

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
import { sanitizeRunnerCheckpoint, type RunnerCheckpoint } from '../learn/lessonCheckpoint'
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
  initialCheckpoint?: RunnerCheckpoint | null
  onCheckpointChange?: (checkpoint: RunnerCheckpoint) => void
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

export function QuestionRunner({ questions, onFinish, onExit, title, finishLabel, initialCheckpoint, onCheckpointChange }: Props) {
  const { t } = useI18n()
  const { play } = useSound()
  const refresh = useRefreshLearningData()
  const restored = useMemo(() => sanitizeRunnerCheckpoint(initialCheckpoint, questions), [initialCheckpoint, questions])
  const [index, setIndex] = useState(() => restored?.index ?? 0)
  const [answer, setAnswer] = useState<AnswerPayload | null>(() => restored?.feedback?.answer ?? null)
  const [phase, setPhase] = useState<Phase>(() => (restored?.feedback ? 'feedback' : 'answering'))
  const [result, setResult] = useState<AnswerResult | null>(() => restored?.feedback?.result ?? null)
  const [error, setError] = useState<ApiError | null>(null)
  const [xpEarned, setXpEarned] = useState(() => restored?.xp ?? 0)
  const [popKey, setPopKey] = useState(0)
  const [attempts, setAttempts] = useState(0)
  const eliminatedByQ = useRef<Record<string, string[]>>(restored?.eliminatedByQuestion ? { ...restored.eliminatedByQuestion } : {})
  // Options the server has already judged wrong for the current single-choice question: ruled out on retry.
  const [eliminated, setEliminated] = useState<ReadonlySet<string>>(() => {
    const qid = questions[restored?.index ?? 0]?.id
    return new Set(qid ? (restored?.eliminatedByQuestion[qid] ?? []) : [])
  })
  const submissionId = useRef(newId())
  // Questions answered correctly at least once this session. A ref (not state updater work) so StrictMode's double
  // invocation of updaters can never miscount.
  const correctIds = useRef<Set<string>>(new Set(restored?.correctIds ?? []))
  const advancingFrom = useRef<number>(-1)
  const lastResetIndex = useRef<number>(index)

  const question = questions[index]
  const last = index === questions.length - 1
  const ready = useMemo(() => isAnswerReady(question, answer), [question, answer])

  const emitCheckpoint = (
    nextIndex: number,
    nextXp: number,
    feedback: RunnerCheckpoint['feedback'] = null,
  ) => {
    onCheckpointChange?.({
      index: nextIndex,
      xp: nextXp,
      correctIds: Array.from(correctIds.current),
      eliminatedByQuestion: { ...eliminatedByQ.current },
      feedback,
    })
  }

  useEffect(() => {
    if (lastResetIndex.current === index) return
    lastResetIndex.current = index
    // New question: fresh answer, fresh idempotency key.
    advancingFrom.current = -1
    setAnswer(null)
    setPhase('answering')
    setResult(null)
    setError(null)
    setAttempts(0)
    const qid = questions[index]?.id
    setEliminated(new Set(qid ? (eliminatedByQ.current[qid] ?? []) : []))
    submissionId.current = newId()
  }, [index, questions])

  const clearTextSelection = () => {
    if (typeof window !== 'undefined') window.getSelection()?.removeAllRanges()
  }

  const check = async () => {
    if (!answer || phase !== 'answering') return
    clearTextSelection()
    setPhase('checking')
    setError(null)
    try {
      const res = await learn.answer(question.id, submissionId.current, answer)
      setResult(res)
      setPhase('feedback')
      if (res.result === 'correct') correctIds.current.add(question.id)
      const nextXp = xpEarned + res.xp_awarded
      setXpEarned(nextXp)
      if (res.result === 'correct') {
        play('correct')
        if (res.xp_awarded > 0) {
          setPopKey((k) => k + 1)
          setTimeout(() => play('xp'), 220)
        }
      } else {
        play('wrong')
        if (answer.option_id) {
          const nextSet = new Set(eliminated)
          nextSet.add(answer.option_id)
          eliminatedByQ.current[question.id] = Array.from(nextSet)
          setEliminated(nextSet)
        }
      }
      emitCheckpoint(index, nextXp, { questionId: question.id, submissionId: submissionId.current, answer, result: res })
      refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, t('error.generic')))
      setPhase('answering') // keep the same submission id: retrying is idempotent on the server
    }
  }

  const tryAgain = () => {
    if (phase !== 'feedback') return
    clearTextSelection()
    setAnswer(null)
    setPhase('answering')
    setResult(null)
    setAttempts((n) => n + 1)
    submissionId.current = newId()
    emitCheckpoint(index, xpEarned, null)
  }

  const next = () => {
    if (phase !== 'feedback' || advancingFrom.current === index) return
    advancingFrom.current = index
    clearTextSelection()
    if (last) {
      onFinish({ total: questions.length, correct: correctIds.current.size, xp: xpEarned })
      return
    }
    const nextIdx = index + 1
    const nextQid = questions[nextIdx]?.id
    lastResetIndex.current = nextIdx
    advancingFrom.current = -1
    setAnswer(null)
    setPhase('answering')
    setResult(null)
    setError(null)
    setAttempts(0)
    setEliminated(new Set(nextQid ? (eliminatedByQ.current[nextQid] ?? []) : []))
    submissionId.current = newId()
    setIndex(nextIdx)
    emitCheckpoint(nextIdx, xpEarned, null)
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

      <footer className={`runner-bar ${correct ? 'is-correct' : ''} ${wrong ? 'is-wrong' : ''}`} aria-live="polite" data-lumo-ignore>
        {phase === 'feedback' && result ? (
          <div key={`feedback-${index}-${attempts}`} className="feedback">
            <Mascot mood={correct ? 'correct' : 'incorrect'} size={72} />
            <div className="feedback-text">
              <div className="feedback-head">
                <strong>{correct ? t('feedback.excellent') : t('feedback.almost')}</strong>
                {correct && result.xp_awarded > 0 && <span className="chip chip-gold">+{result.xp_awarded} XP</span>}
              </div>
              {result.explanation && <span className="feedback-explain">{result.explanation}</span>}
            </div>
            <XpPop amount={correct ? result.xp_awarded : 0} trigger={popKey} />
            <div className="feedback-actions">
              {wrong && (
                <button key="try-again-btn" type="button" className="btn btn-soft" onClick={tryAgain}>
                  <RotateCcw size={18} aria-hidden /> {t('action.try_again')}
                </button>
              )}
              <button key="continue-btn" type="button" className={`btn ${correct ? 'btn-go' : 'btn-ghost'}`} onClick={next}>
                {last ? (finishLabel ?? t('action.complete')) : t('action.continue')} <ArrowRight size={18} aria-hidden />
              </button>
            </div>
          </div>
        ) : (
          <button key="check-btn" type="button" className="btn btn-go btn-lg btn-block runner-check" disabled={!ready || phase === 'checking'} onClick={() => void check()}>
            <Check size={22} aria-hidden /> {phase === 'checking' ? t('ex.checking') : t('action.check_answer')}
          </button>
        )}
      </footer>
      {correct && <Confetti count={14} />}
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { ArrowLeft, ArrowRight, Award, BookOpen, Check, Map as MapIcon, Mic, RotateCcw, Trophy, X } from 'lucide-react'
import { learn } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import type { AnswerPayload, ChallengeResult, QuestionOut, UnitDetail } from '../../api/types'
import { useI18n } from '../../i18n/i18n'
import { registerActiveSessionGuard } from '../../platform/nativeLifecycle'
import { useSound } from '../../sound/sound'
import { Mascot } from '../../ui/Mascot'
import { SoundToggle } from '../../ui/SoundToggle'
import { AnimatedNumber, Confetti, ErrorState, LoadingBlock, ProgressBar } from '../../ui/primitives'
import { RegionScene, unitIcon, wordIcon } from '../../ui/scenes'
import { QuestionInput } from '../exercises/QuestionInput'
import { newId, QuestionRunner, useRefreshLearningData, type RunnerSummary } from '../exercises/QuestionRunner'
import { SpeakButton } from '../exercises/SpeakButton'
import { isAnswerReady } from '../exercises/helpers'
import { SpeakDrill, type DrillPhrase } from '../speaking/SpeakDrill'
import { useLearningLanguage } from '../shared/useLearningLanguage'
import { useSectionScene } from '../shared/useSectionScene'
import { AchievementReveal } from '../app/AchievementReveal'
import { useNewAchievements } from '../app/achievementWatch'

export type Step = 'intro' | 'vocab' | 'speak' | 'sentences' | 'practice' | 'challenge' | 'results'

export default function LessonPlayer() {
  const { unitId = '' } = useParams()
  const navigate = useNavigate()
  const { t } = useI18n()
  const unitQ = useQuery({ queryKey: ['unit', unitId], queryFn: () => learn.unit(unitId) })
  const practiceQ = useQuery({ queryKey: ['unit-questions', unitId, false], queryFn: () => learn.questions(unitId, false) })
  const challengeQ = useQuery({ queryKey: ['unit-questions', unitId, true], queryFn: () => learn.questions(unitId, true) })

  if (unitQ.isPending || practiceQ.isPending || challengeQ.isPending) {
    return <div className="container lesson-wrap"><LoadingBlock rows={4} label={t('lesson.loading')} /></div>
  }
  const failed = unitQ.error ?? practiceQ.error ?? challengeQ.error
  if (failed) {
    const locked = failed instanceof ApiError && failed.status === 403
    return (
      <div className="container lesson-wrap">
        {locked ? (
          <div className="state panel" role="alert">
            <Mascot mood="sleep" size={120} />
            <h2>{t('unit.locked')}</h2>
            <p>{t('unit.locked.text')}</p>
            <Link className="btn btn-go" to="/app/learn">{t('unit.backPath')}</Link>
          </div>
        ) : (
          <ErrorState error={failed} onRetry={() => { void unitQ.refetch(); void practiceQ.refetch(); void challengeQ.refetch() }} />
        )}
      </div>
    )
  }
  if (!unitQ.data || !practiceQ.data || !challengeQ.data) return <div className="container lesson-wrap"><LoadingBlock rows={4} label={t('lesson.loading')} /></div>
  return <Lesson unit={unitQ.data} practice={practiceQ.data} challenge={challengeQ.data} onExit={() => navigate(`/app/learn/unit/${unitId}`, { replace: true })} />
}

/** Which stages a unit has, in order. Sentences also unlock the speaking drill; units without a challenge finish at the results. */
export function lessonSteps(unit: Pick<UnitDetail, 'vocabulary' | 'sentences'>, practiceCount: number, challengeCount: number): Step[] {
  const list: Step[] = ['intro']
  if (unit.vocabulary.length) list.push('vocab')
  if (unit.sentences.length) list.push('speak', 'sentences')
  if (practiceCount) list.push('practice')
  if (challengeCount) list.push('challenge')
  list.push('results')
  return list
}

function Lesson({ unit, practice, challenge, onExit }: { unit: UnitDetail; practice: QuestionOut[]; challenge: QuestionOut[]; onExit: () => void }) {
  const { t } = useI18n()
  const { play } = useSound()
  const refresh = useRefreshLearningData()
  const { kind } = useSectionScene(unit.section_id)
  const steps = useMemo(() => lessonSteps(unit, practice.length, challenge.length), [unit, practice.length, challenge.length])
  const [stepIndex, setStepIndex] = useState(0)
  const [summary, setSummary] = useState<RunnerSummary | null>(null)
  const [result, setResult] = useState<ChallengeResult | null>(null)
  const [completionError, setCompletionError] = useState<ApiError | null>(null)
  const [completed, setCompleted] = useState(false)
  const [completeTry, setCompleteTry] = useState(0)
  const step = steps[stepIndex]
  const started = useRef(false)

  useEffect(() => {
    if (step === 'results') return
    return registerActiveSessionGuard(() => ({
      title: t('native.leave.title'),
      message: t('native.leave.lesson'),
      confirmLabel: t('native.leave.confirm'),
      cancelLabel: t('native.leave.stay'),
      onConfirmLeave: onExit,
    }))
  }, [step, onExit, t])

  // Opening the lesson starts the unit on the server (idempotent) so progress and vocabulary are recorded.
  useEffect(() => {
    if (started.current) return
    started.current = true
    learn.start(unit.id).then(refresh).catch(() => { /* the lesson still works; answers will surface real errors */ })
  }, [unit.id, refresh])

  // Units without a challenge are completed by finishing the lesson (POST /complete), as the backend specifies.
  useEffect(() => {
    if (step !== 'results' || challenge.length || completed) return
    setCompletionError(null)
    learn
      .complete(unit.id)
      .then(() => { setCompleted(true); play('complete'); refresh() })
      .catch((e) => setCompletionError(e instanceof ApiError ? e : new ApiError(0, t('error.generic'))))
  }, [step, challenge.length, completed, unit.id, play, refresh, completeTry, t])

  const advance = () => setStepIndex((i) => Math.min(i + 1, steps.length - 1))
  const stageName = t(`lesson.stage.${step}` as const)

  if (step === 'practice') {
    return (
      <div className="container lesson-wrap">
        <QuestionRunner title={t('lesson.practiceTitle', { unit: unit.title })} questions={practice} onExit={onExit} onFinish={(s) => { setSummary(s); advance() }} />
      </div>
    )
  }

  return (
    <div className="container lesson-wrap">
      <header className="runner-top">
        <button type="button" className="icon-btn" onClick={onExit} aria-label={t('lesson.leave')}>
          <X size={22} aria-hidden />
        </button>
        <ProgressBar value={(stepIndex / (steps.length - 1)) * 100} label={t('lesson.progress', { stage: stageName })} />
        <SoundToggle />
      </header>
      <StageTrack steps={steps} current={stepIndex} />
      <div className="lesson-banner" aria-hidden>
        <RegionScene kind={kind} />
        <span className="lesson-banner-title">{unit.title}</span>
      </div>

      {step === 'intro' && <IntroStep unit={unit} onNext={advance} />}
      {step === 'vocab' && <VocabStep unit={unit} onNext={advance} />}
      {step === 'speak' && <SpeakStep unit={unit} onNext={advance} />}
      {step === 'sentences' && <SentenceStep unit={unit} onNext={advance} />}
      {step === 'challenge' && (
        <ChallengeStep
          unit={unit}
          questions={challenge}
          onResult={(r) => { setResult(r); if (r.passed) play('complete'); else play('wrong'); refresh(); advance() }}
        />
      )}
      {step === 'results' && (
        <ResultsStep
          unit={unit}
          practice={summary}
          result={result}
          questions={challenge}
          noChallenge={!challenge.length}
          completed={completed}
          completionError={completionError}
          onRetryChallenge={() => { setResult(null); setStepIndex(steps.indexOf('challenge')) }}
          onRetryComplete={() => setCompleteTry((n) => n + 1)}
        />
      )}
    </div>
  )
}

/** Stage tracker: one pip per stage, so the learner always sees where they are in the mission. */
function StageTrack({ steps, current }: { steps: Step[]; current: number }) {
  const { t } = useI18n()
  return (
    <ol className="stage-track" aria-label={t('unit.stages')}>
      {steps.map((s, i) => (
        <li key={s} className={i < current ? 'is-done' : i === current ? 'is-current' : ''} aria-current={i === current ? 'step' : undefined}>
          <span className="stage-pip">{i < current ? <Check size={14} aria-hidden /> : i + 1}</span>
          <span className="stage-name">{t(`lesson.stage.${s}` as const)}</span>
        </li>
      ))}
    </ol>
  )
}

/* ---------------- steps ---------------- */

function IntroStep({ unit, onNext }: { unit: UnitDetail; onNext: () => void }) {
  const { t } = useI18n()
  const Icon = unitIcon(unit.slug)
  return (
    <motion.section className="panel reward-panel" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
      <div className="intro-hero">
        <Mascot mood="greeting" size={140} float />
        <span className="intro-badge" aria-hidden><Icon size={40} /></span>
      </div>
      <h1 className="lesson-title">{unit.title}</h1>
      {unit.goal && <p className="lead">{unit.goal}</p>}
      {unit.intro && <p>{unit.intro}</p>}
      <ul className="lesson-facts">
        <li><BookOpen size={18} aria-hidden /> {t('lesson.newWords', { n: unit.vocabulary.length })}</li>
        {unit.sentences.length > 0 && <li><Mic size={18} aria-hidden /> {t('lesson.stage.speak')}</li>}
        {unit.challenge_question_count > 0 && <li><Trophy size={18} aria-hidden /> {t('lesson.challengeFacts', { percent: unit.pass_threshold_percent })}</li>}
      </ul>
      <button type="button" className="btn btn-go btn-lg" onClick={onNext}>
        {t('action.continue')} <ArrowRight size={20} aria-hidden />
      </button>
    </motion.section>
  )
}

function VocabStep({ unit, onNext }: { unit: UnitDetail; onNext: () => void }) {
  const { t } = useI18n()
  const lang = useLearningLanguage()
  const [i, setI] = useState(0)
  const word = unit.vocabulary[i]
  const last = i === unit.vocabulary.length - 1
  const Icon = wordIcon(word.meaning ?? '') ?? wordIcon(word.word)
  return (
    <section aria-label={t('lesson.words.label')}>
      <motion.div key={word.id} className="card word-card" initial={{ opacity: 0, rotateY: -25 }} animate={{ opacity: 1, rotateY: 0 }}>
        <span className="chip">{t('lesson.wordOf', { n: i + 1, total: unit.vocabulary.length })}</span>
        <span className="word-guide" aria-hidden><Mascot mood="teaching" size={92} /></span>
        {Icon && <span className="word-art" aria-hidden><Icon size={48} /></span>}
        <p className="word-big" lang={lang}>{word.word}</p>
        {word.pronunciation && <p className="muted">/{word.pronunciation}/</p>}
        <SpeakButton text={word.word} lang={lang} audioRef={word.audio_ref} />
        {word.meaning && (
          <p className="word-meaning">
            {word.meaning}
            {word.is_fallback && <span className="chip chip-sky" title={t('lesson.fallbackMeaning.title')}>{t('lesson.fallbackMeaning')}</span>}
          </p>
        )}
      </motion.div>
      <div className="step-actions">
        <button type="button" className="btn btn-soft" onClick={() => setI((n) => n - 1)} disabled={i === 0}>
          <ArrowLeft size={18} aria-hidden /> {t('common.back')}
        </button>
        <button type="button" className="btn btn-go" onClick={() => (last ? onNext() : setI((n) => n + 1))}>
          {last ? t('lesson.toSpeak') : t('lesson.nextWord')} <ArrowRight size={18} aria-hidden />
        </button>
      </div>
    </section>
  )
}

/** The "Say it" stage: up to three of the unit's own sentences, drilled out loud (see SpeakDrill for what it does and does not do). */
function SpeakStep({ unit, onNext }: { unit: UnitDetail; onNext: () => void }) {
  const { t } = useI18n()
  const lang = useLearningLanguage()
  const phrases = useMemo<DrillPhrase[]>(
    () => unit.sentences.slice(0, 3).map((s) => ({ text: s.text, meaning: s.translation, meaningIsFallback: s.is_fallback })),
    [unit.sentences],
  )
  const [started, setStarted] = useState(false)
  if (!started) {
    return (
      <motion.section className="panel reward-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <Mascot mood="speaking" size={130} float />
        <h1 className="lesson-title">{t('drill.title')}</h1>
        <p className="lead">{t('drill.intro')}</p>
        <div className="step-actions">
          <button type="button" className="btn btn-go btn-lg" onClick={() => setStarted(true)}><Mic size={20} aria-hidden /> {t('drill.title')}</button>
          <button type="button" className="btn btn-ghost" onClick={onNext}>{t('drill.skip')}</button>
        </div>
      </motion.section>
    )
  }
  return <SpeakDrill phrases={phrases} lang={lang} onDone={onNext} />
}

function SentenceStep({ unit, onNext }: { unit: UnitDetail; onNext: () => void }) {
  const { t } = useI18n()
  const lang = useLearningLanguage()
  return (
    <section aria-label={t('lesson.sentences.label')} className="stack">
      {unit.sentences.map((s, idx) => (
        <motion.div key={s.id} className="card sentence-card" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: idx * 0.07 }}>
          <div>
            <p className="sentence-text" lang={lang}>{s.text}</p>
            {s.translation && <p className="muted">{s.translation}{s.is_fallback && <span className="chip chip-sky" title={t('lesson.fallbackMeaning.title')}>{t('lesson.fallbackMeaning')}</span>}</p>}
          </div>
          <SpeakButton text={s.text} lang={lang} audioRef={s.audio_ref} />
        </motion.div>
      ))}
      <button type="button" className="btn btn-go btn-lg" onClick={onNext}>
        {t('lesson.startPractice')} <ArrowRight size={20} aria-hidden />
      </button>
    </section>
  )
}

function ChallengeStep({ unit, questions, onResult }: { unit: UnitDetail; questions: QuestionOut[]; onResult: (r: ChallengeResult) => void }) {
  const { t } = useI18n()
  const [started, setStarted] = useState(false)
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, AnswerPayload | null>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const attemptId = useRef(newId())

  if (!started) {
    return (
      <motion.section className="panel reward-panel challenge-intro" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <Mascot mood="thinking" size={130} float />
        <h1 className="lesson-title">{t('lesson.challenge.title')}</h1>
        <p className="lead">{t('lesson.challenge.lead', { n: questions.length, percent: unit.pass_threshold_percent })}</p>
        <p className="muted">{t('lesson.challenge.private')}</p>
        <button type="button" className="btn btn-go btn-lg" onClick={() => setStarted(true)}>{t('lesson.challenge.begin')}</button>
      </motion.section>
    )
  }

  const q = questions[index]
  const answer = answers[q.id] ?? null
  const last = index === questions.length - 1

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const payload = questions.map((question) => ({ question_id: question.id, answer: answers[question.id] as AnswerPayload }))
      const res = await learn.challenge(unit.id, attemptId.current, payload)
      onResult(res)
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, t('error.generic')))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <ProgressBar tone="gold" value={((index + 1) / questions.length) * 100} label={t('lesson.challenge.question', { n: index + 1, total: questions.length })} />
      <p className="muted small">{t('lesson.challenge.question', { n: index + 1, total: questions.length })}</p>
      <div className="card paper-stage">
        <QuestionInput question={q} answer={answer} onAnswer={(a) => setAnswers((m) => ({ ...m, [q.id]: a }))} disabled={busy} />
      </div>
      {error && <div className="notice notice-error" role="alert"><span>{error.message}</span></div>}
      <div className="step-actions">
        <button type="button" className="btn btn-soft" disabled={index === 0 || busy} onClick={() => setIndex((n) => n - 1)}>
          <ArrowLeft size={18} aria-hidden /> {t('common.back')}
        </button>
        {last ? (
          <button type="button" className="btn btn-gold" disabled={busy || !questions.every((x) => isAnswerReady(x, answers[x.id] ?? null))} onClick={() => void submit()}>
            <Trophy size={18} aria-hidden /> {busy ? t('lesson.challenge.scoring') : error ? t('lesson.challenge.resubmit') : t('lesson.challenge.finish')}
          </button>
        ) : (
          <button type="button" className="btn btn-go" disabled={!isAnswerReady(q, answer)} onClick={() => setIndex((n) => n + 1)}>
            {t('common.next')} <ArrowRight size={18} aria-hidden />
          </button>
        )}
      </div>
    </section>
  )
}

function ResultsStep({
  unit,
  practice,
  result,
  questions,
  noChallenge,
  completed,
  completionError,
  onRetryChallenge,
  onRetryComplete,
}: {
  unit: UnitDetail
  practice: RunnerSummary | null
  result: ChallengeResult | null
  questions: QuestionOut[]
  noChallenge: boolean
  completed: boolean
  completionError: ApiError | null
  onRetryChallenge: () => void
  onRetryComplete: () => void
}) {
  const { t } = useI18n()
  const passed = noChallenge ? completed : !!result?.passed
  const { fresh, dismiss } = useNewAchievements(passed || !!result)
  const xp = (practice?.xp ?? 0) + (result?.xp_awarded ?? 0)

  if (noChallenge && completionError) {
    return (
      <div className="panel reward-panel">
        <ErrorState error={completionError} onRetry={onRetryComplete} />
      </div>
    )
  }
  if (noChallenge && !completed) return <LoadingBlock rows={2} label={t('lesson.results.finishing')} />

  return (
    <motion.section className={`panel reward-panel result-card ${passed ? 'is-passed' : ''}`} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}>
      {passed && <Confetti />}
      <Mascot mood={passed ? (result?.next_unit ? 'unlock' : 'celebrate') : 'thinking'} size={150} float />
      <h1 className="lesson-title">{passed ? t('unit.complete') : t('lesson.results.failed')}</h1>
      {result && (
        <>
          <p className="score-big"><AnimatedNumber value={result.percent} />%</p>
          <p className="lead">
            {t('lesson.results.score', { correct: result.correct_count, total: result.total_count })}{' '}
            {passed ? t('lesson.results.passed', { percent: result.pass_threshold_percent }) : t('lesson.results.needs', { percent: result.pass_threshold_percent })}
          </p>
        </>
      )}
      {!result && passed && <p className="lead">{t('lesson.results.finished', { unit: unit.title })}</p>}
      <div className="row result-chips">
        {xp > 0 && <span className="chip chip-gold"><Award size={16} aria-hidden /> {t('lesson.results.xp', { n: xp })}</span>}
        {practice && <span className="chip chip-green">{t('lesson.results.practice', { correct: practice.correct, total: practice.total })}</span>}
      </div>

      {result?.results && (
        <ul className="review-list" aria-label={t('lesson.results.answers')}>
          {result.results.map((r) => {
            const q = questions.find((x) => x.id === r.question_id)
            return (
              <li key={r.question_id} className={r.result === 'correct' ? 'is-correct' : 'is-wrong'}>
                <strong>{r.result === 'correct' ? t('feedback.correct') : t('lesson.results.review')}</strong>
                <span>{q?.prompt}</span>
                {r.explanation && <em>{r.explanation}</em>}
              </li>
            )
          })}
        </ul>
      )}
      {result && !passed && <p className="muted">{t('lesson.results.private')}</p>}

      <div className="step-actions">
        {!passed && !noChallenge && (
          <>
            <button type="button" className="btn btn-gold" onClick={onRetryChallenge}><RotateCcw size={18} aria-hidden /> {t('lesson.results.retake')}</button>
            <Link className="btn btn-soft" to={`/app/learn/unit/${unit.id}`}>{t('lesson.results.reviewUnit')}</Link>
          </>
        )}
        {passed && result?.next_unit && (
          <Link className="btn btn-go btn-lg" to={`/app/learn/unit/${result.next_unit.id}`}>{t('lesson.results.next', { unit: result.next_unit.title })} <ArrowRight size={20} aria-hidden /></Link>
        )}
        <Link className="btn btn-soft" to="/app/learn"><MapIcon size={18} aria-hidden /> {t('unit.backPath')}</Link>
      </div>
      {fresh.length > 0 && <AchievementReveal items={fresh} xp={xp} onDone={dismiss} />}
    </motion.section>
  )
}

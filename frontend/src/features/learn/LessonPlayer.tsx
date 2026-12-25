import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { ArrowLeft, ArrowRight, Award, BookOpen, Check, Map as MapIcon, Mic, RotateCcw, Trophy, X } from 'lucide-react'
import { learn } from '../../api/endpoints'
import { ApiError } from '../../api/client'
import type { AnswerPayload, ChallengeResult, CheckpointStateOut, QuestionOut, UnitDetail } from '../../api/types'
import { useOptionalAuthUser } from '../../auth/auth'
import { isNativePlatform } from '../../config'
import { useI18n } from '../../i18n/i18n'
import { registerActiveSessionGuard, subscribeAppVisibility } from '../../platform/nativeLifecycle'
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
import {
  clearLessonCheckpoint,
  fetchRemoteCheckpointSafe,
  fromServerCheckpoint,
  hasResumableLessonProgress,
  markLessonRestartPending,
  readLessonCheckpoint,
  reconcileRemoteCheckpoint,
  resolveResumedStepIndex,
  sanitizeChallengeCheckpoint,
  sanitizeRunnerCheckpoint,
  toServerCheckpointPayload,
  unitCheckpointQueryKey,
  writeLessonCheckpoint,
  type ChallengeCheckpoint,
  type LessonCheckpoint,
  type RunnerCheckpoint,
} from './lessonCheckpoint'

export type Step = 'intro' | 'vocab' | 'speak' | 'sentences' | 'practice' | 'challenge' | 'results'

export default function LessonPlayer() {
  const { unitId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const user = useOptionalAuthUser()
  const languageCode = useLearningLanguage()
  const unitQ = useQuery({ queryKey: ['unit', unitId], queryFn: () => learn.unit(unitId) })
  const practiceQ = useQuery({ queryKey: ['unit-questions', unitId, false], queryFn: () => learn.questions(unitId, false) })
  const challengeQ = useQuery({ queryKey: ['unit-questions', unitId, true], queryFn: () => learn.questions(unitId, true) })
  const coursesQ = useQuery({ queryKey: ['courses'], queryFn: learn.courses, staleTime: 60_000, enabled: !!user?.id })

  const restartRequested = searchParams.get('restart') === '1'
  const hadRestartParam = useRef(restartRequested)
  if (restartRequested) hadRestartParam.current = true
  const restartHandled = useRef(false)
  const restartPromiseRef = useRef<Promise<void> | null>(null)
  if (hadRestartParam.current && !restartHandled.current && user?.id && unitId) {
    restartHandled.current = true
    const existingLocal = readLessonCheckpoint({ userId: user.id, languageCode, unitId })
    const cachedRemote = queryClient.getQueryData<CheckpointStateOut | null>(unitCheckpointQueryKey(user.id, languageCode, unitId))
    const hasKnownVersion = existingLocal !== null || (cachedRemote !== undefined && cachedRemote !== null)
    const knownVersion = hasKnownVersion
      ? Math.max(existingLocal?.serverVersion ?? 0, cachedRemote?.version ?? 0)
      : undefined
    markLessonRestartPending({ userId: user.id, languageCode, unitId, serverVersion: knownVersion })
    restartPromiseRef.current = (async () => {
      try {
        let baseVersion = knownVersion
        if (baseVersion === undefined) {
          const remote = await fetchRemoteCheckpointSafe(unitId)
          if (!remote) return
          baseVersion = remote.version
        }
        const res = await learn.resetCheckpoint(unitId, baseVersion)
        queryClient.setQueryData(unitCheckpointQueryKey(user.id, languageCode, unitId), res)
        if (res.applied || (res.passed && !res.checkpoint)) {
          clearLessonCheckpoint({ userId: user.id, languageCode, unitId })
        }
        /* on conflict, preserve pendingReset tombstone until Lesson's hydrate() reconciles and calls applyRemoteState(remote) */
      } catch {
        /* preserve pendingReset tombstone with base_version locally so sync retries safely when online */
      }
    })()
  }

  useEffect(() => {
    if (!restartRequested || (unitQ.isPending && !user?.id)) return
    const next = new URLSearchParams(searchParams)
    next.delete('restart')
    setSearchParams(next, { replace: true })
  }, [restartRequested, unitQ.isPending, user?.id, searchParams, setSearchParams])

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
  return (
    <Lesson
      unit={unitQ.data}
      practice={practiceQ.data}
      challenge={challengeQ.data}
      userId={user?.id ?? null}
      languageCode={languageCode}
      courseId={coursesQ.data?.[0]?.id ?? null}
      restart={restartRequested || hadRestartParam.current || restartHandled.current}
      restartPromise={restartPromiseRef.current}
      onExit={() => navigate(`/app/learn/unit/${unitId}`, { replace: true })}
    />
  )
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

function Lesson({
  unit,
  practice,
  challenge,
  userId,
  languageCode,
  courseId,
  restart,
  restartPromise,
  onExit,
}: {
  unit: UnitDetail
  practice: QuestionOut[]
  challenge: QuestionOut[]
  userId: string | null
  languageCode: string
  courseId: string | null
  restart: boolean
  restartPromise: Promise<void> | null
  onExit: () => void
}) {
  const { t } = useI18n()
  const { play } = useSound()
  const refresh = useRefreshLearningData()
  const queryClient = useQueryClient()
  const { kind } = useSectionScene(unit.section_id)
  const steps = useMemo(() => lessonSteps(unit, practice.length, challenge.length), [unit, practice.length, challenge.length])

  const initialCp = useMemo<LessonCheckpoint | null>(() => {
    if (restart || !userId) return null
    return readLessonCheckpoint({ userId, languageCode, courseId, unitId: unit.id })
  }, [restart, userId, languageCode, courseId, unit.id])

  const [stepIndex, setStepIndex] = useState(() => resolveResumedStepIndex(initialCp, steps, unit))
  const [vocabIndex, setVocabIndex] = useState(() => Math.max(0, Math.min(initialCp?.vocabIndex ?? 0, Math.max(0, unit.vocabulary.length - 1))))
  const [speakStarted, setSpeakStarted] = useState(() => Boolean(initialCp?.speakStarted))
  const [speakIndex, setSpeakIndex] = useState(() => Math.max(0, Math.min(initialCp?.speakIndex ?? 0, Math.max(0, Math.min(3, unit.sentences.length) - 1))))
  const [practiceCp, setPracticeCp] = useState<RunnerCheckpoint | null>(() => sanitizeRunnerCheckpoint(initialCp?.practice, practice))
  const [summary, setSummary] = useState<RunnerSummary | null>(() => initialCp?.practiceSummary ?? null)
  const [challengeCp, setChallengeCp] = useState<ChallengeCheckpoint | null>(() => sanitizeChallengeCheckpoint(initialCp?.challenge, challenge))
  const [runnerResetKey, setRunnerResetKey] = useState(0)
  const [result, setResult] = useState<ChallengeResult | null>(null)
  const [completionError, setCompletionError] = useState<ApiError | null>(null)
  const [completed, setCompleted] = useState(false)
  const [completeTry, setCompleteTry] = useState(0)
  const step = steps[stepIndex]
  const started = useRef(false)

  const serverVersionRef = useRef<number>(initialCp?.serverVersion ?? 0)
  const syncInitializedRef = useRef<boolean>(false)
  const startPromiseRef = useRef<Promise<unknown> | null>(null)
  const inFlightPutRef = useRef<boolean>(false)
  const queuedCpRef = useRef<LessonCheckpoint | null>(null)
  const debounceTimerRef = useRef<number | null>(null)
  const syncSeqRef = useRef<number>(0)
  const latestResponseSeqRef = useRef<number>(0)
  const mountedRef = useRef<boolean>(true)
  const suppressNextSyncRef = useRef<boolean>(false)

  const latestCp = useRef<LessonCheckpoint | null>(null)
  latestCp.current = userId
    ? {
        version: 1,
        serverVersion: serverVersionRef.current,
        userId,
        unitId: unit.id,
        sectionId: unit.section_id,
        languageCode,
        courseId,
        step,
        vocabIndex,
        speakStarted,
        speakIndex,
        practice: practiceCp,
        practiceSummary: summary,
        challenge: challengeCp,
        updatedAt: Date.now(),
        dirty: true,
      }
    : null

  const applyRemoteState = useCallback(
    (remote: CheckpointStateOut) => {
      if (!userId || !mountedRef.current) return
      serverVersionRef.current = remote.version
      queryClient.setQueryData(unitCheckpointQueryKey(userId, languageCode, unit.id), remote)

      if (!remote.checkpoint || (remote.passed && !remote.checkpoint)) {
        clearLessonCheckpoint({ userId, languageCode, unitId: unit.id })
        suppressNextSyncRef.current = true
        setStepIndex(0)
        setVocabIndex(0)
        setSpeakStarted(false)
        setSpeakIndex(0)
        setPracticeCp(null)
        setSummary(null)
        setChallengeCp(null)
        setRunnerResetKey((k) => k + 1)
        return
      }

      const adopted = fromServerCheckpoint(remote, { userId, sectionId: unit.section_id })
      if (!adopted) return
      writeLessonCheckpoint(adopted)
      suppressNextSyncRef.current = true
      setStepIndex(resolveResumedStepIndex(adopted, steps, unit))
      setVocabIndex(Math.max(0, Math.min(adopted.vocabIndex, Math.max(0, unit.vocabulary.length - 1))))
      setSpeakStarted(adopted.speakStarted)
      setSpeakIndex(Math.max(0, Math.min(adopted.speakIndex, Math.max(0, Math.min(3, unit.sentences.length) - 1))))
      setPracticeCp(sanitizeRunnerCheckpoint(adopted.practice, practice))
      setSummary(adopted.practiceSummary)
      setChallengeCp(sanitizeChallengeCheckpoint(adopted.challenge, challenge))
      setRunnerResetKey((k) => k + 1)
    },
    [userId, languageCode, unit, steps, practice, challenge, queryClient],
  )
  const applyRemoteStateRef = useRef(applyRemoteState)
  applyRemoteStateRef.current = applyRemoteState

  const flushRemoteCheckpoint = useCallback(
    async (explicitCp?: LessonCheckpoint | null) => {
      if (!userId || !mountedRef.current) return
      const target = explicitCp ?? latestCp.current
      if (!target || target.step === 'results' || target.pendingReset || !hasResumableLessonProgress(target)) return
      if (!syncInitializedRef.current) {
        queuedCpRef.current = target
        return
      }
      if (inFlightPutRef.current) {
        queuedCpRef.current = target
        return
      }
      const payload = toServerCheckpointPayload(target)
      if (!payload) return

      inFlightPutRef.current = true
      const seq = ++syncSeqRef.current
      try {
        if (startPromiseRef.current) {
          await startPromiseRef.current.catch(() => {})
        }
        const res = await learn.saveCheckpoint(unit.id, {
          base_version: serverVersionRef.current,
          checkpoint: payload,
        })
        if (seq >= latestResponseSeqRef.current) {
          latestResponseSeqRef.current = seq
          serverVersionRef.current = res.version
          if (mountedRef.current) {
            queryClient.setQueryData(unitCheckpointQueryKey(userId, languageCode, unit.id), res)
          }
          if (res.applied) {
            if (!queuedCpRef.current && latestCp.current && latestCp.current.step !== 'results') {
              writeLessonCheckpoint({ ...target, serverVersion: res.version, dirty: false })
            }
          } else if (res.conflict) {
            queuedCpRef.current = null
            applyRemoteState(res)
          }
        }
      } catch {
        /* preserve local dirty checkpoint as offline fallback for retry */
      } finally {
        inFlightPutRef.current = false
        const queued = queuedCpRef.current
        if (queued && mountedRef.current) {
          queuedCpRef.current = null
          void flushRemoteCheckpoint(queued)
        }
      }
    },
    [userId, unit.id, languageCode, queryClient, applyRemoteState],
  )

  const saveLocalNow = useCallback(
    (override?: Partial<LessonCheckpoint>) => {
      if (!userId || !latestCp.current) return null
      const next: LessonCheckpoint = {
        ...latestCp.current,
        ...override,
        serverVersion: serverVersionRef.current,
        dirty: true,
        updatedAt: Date.now(),
      }
      if (next.step === 'results') return null
      if (hasResumableLessonProgress(next)) {
        writeLessonCheckpoint(next)
      }
      return next
    },
    [userId],
  )

  const flushImmediate = useCallback(
    (override?: Partial<LessonCheckpoint>) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      const next = saveLocalNow(override)
      if (next) void flushRemoteCheckpoint(next)
    },
    [saveLocalNow, flushRemoteCheckpoint],
  )

  const prevStateRef = useRef<{
    step: Step
    practiceCp: RunnerCheckpoint | null
    challengeStarted: boolean
    challengeIndex: number
  } | null>(null)

  useEffect(() => {
    if (!userId) return
    if (step === 'results') {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      queuedCpRef.current = null
      const passed = !challenge.length ? completed : !!result?.passed
      if (passed) {
        clearLessonCheckpoint({ userId, languageCode, unitId: unit.id })
        void queryClient.invalidateQueries({ queryKey: unitCheckpointQueryKey(userId, languageCode, unit.id) })
      } else if (result && !result.passed) {
        // Failed challenge: keep the checkpoint at the challenge entry so reopening goes straight to retaking.
        writeLessonCheckpoint({
          version: 1,
          serverVersion: serverVersionRef.current,
          userId,
          unitId: unit.id,
          sectionId: unit.section_id,
          languageCode,
          courseId,
          step: 'challenge',
          vocabIndex,
          speakStarted,
          speakIndex,
          practice: practiceCp,
          practiceSummary: summary,
          challenge: { started: false, index: 0, answers: {} },
          updatedAt: Date.now(),
          dirty: false,
        })
        void fetchRemoteCheckpointSafe(unit.id).then((remote) => {
          if (remote && mountedRef.current) {
            serverVersionRef.current = remote.version
            queryClient.setQueryData(unitCheckpointQueryKey(userId, languageCode, unit.id), remote)
          }
        })
      }
      prevStateRef.current = null
      return
    }

    if (suppressNextSyncRef.current) {
      suppressNextSyncRef.current = false
      prevStateRef.current = {
        step,
        practiceCp,
        challengeStarted: Boolean(challengeCp?.started),
        challengeIndex: challengeCp?.index ?? 0,
      }
      return
    }

    const next = saveLocalNow()
    const prev = prevStateRef.current
    const challengeStarted = Boolean(challengeCp?.started)
    const challengeIndex = challengeCp?.index ?? 0
    prevStateRef.current = { step, practiceCp, challengeStarted, challengeIndex }

    if (!next || !hasResumableLessonProgress(next)) return

    if (prev === null) {
      // Initial mount: hydration effect decides whether to adopt remote or flush dirty local state.
      return
    }

    const isCriticalTransition =
      prev.step !== step ||
      prev.practiceCp !== practiceCp ||
      prev.challengeStarted !== challengeStarted ||
      prev.challengeIndex !== challengeIndex

    if (isCriticalTransition) {
      flushImmediate()
      return
    }

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current)
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null
      void flushRemoteCheckpoint()
    }, 600)
  }, [step, vocabIndex, speakStarted, speakIndex, practiceCp, summary, challengeCp, completed, result, challenge.length, userId, languageCode, unit.id, unit.section_id, courseId, queryClient, saveLocalNow, flushImmediate, flushRemoteCheckpoint])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
    }
  }, [])

  // Hydrate and reconcile with server checkpoint on mount.
  useEffect(() => {
    if (!userId) return
    let active = true
    void (async () => {
      if (restartPromise) {
        await restartPromise.catch(() => {})
      }
      const remote = await fetchRemoteCheckpointSafe(unit.id)
      if (!active || !mountedRef.current) return
      if (!remote) {
        syncInitializedRef.current = true
        return
      }

      queryClient.setQueryData(unitCheckpointQueryKey(userId, languageCode, unit.id), remote)
      const localSnapshot = readLessonCheckpoint({ userId, languageCode, courseId, unitId: unit.id })
      const { action, effective } = reconcileRemoteCheckpoint(localSnapshot, remote, {
        userId,
        sectionId: unit.section_id,
      })

      if (action === 'push_reset') {
        try {
          const res = await learn.resetCheckpoint(unit.id, localSnapshot?.serverVersion ?? 0)
          serverVersionRef.current = res.version
          queryClient.setQueryData(unitCheckpointQueryKey(userId, languageCode, unit.id), res)
          if (res.applied || (res.passed && !res.checkpoint)) {
            clearLessonCheckpoint({ userId, languageCode, unitId: unit.id })
          } else if (res.conflict) {
            applyRemoteState(res)
          }
        } catch {
          /* retry on next online check */
        }
        syncInitializedRef.current = true
        return
      }

      if (action === 'clear_local') {
        queuedCpRef.current = null
        applyRemoteState(remote)
        syncInitializedRef.current = true
        return
      }

      if (action === 'adopt_remote' && effective) {
        queuedCpRef.current = null
        applyRemoteState(remote)
        syncInitializedRef.current = true
        return
      }

      serverVersionRef.current = remote.version
      syncInitializedRef.current = true
      const pending = queuedCpRef.current ?? (action === 'push_local' ? localSnapshot : null)
      queuedCpRef.current = null
      if (pending && hasResumableLessonProgress(pending)) {
        void flushRemoteCheckpoint(pending)
      }
    })()
    return () => {
      active = false
    }
    // Intentionally run once per lesson mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit.id, userId])

  useEffect(() => {
    if (!userId) return
    const flush = () => flushImmediate()
    const onVisibility = () => {
      if (document.hidden) flush()
    }
    const onOnline = () => {
      const local = readLessonCheckpoint({ userId, languageCode, courseId, unitId: unit.id })
      if (local?.pendingReset) {
        void learn
          .resetCheckpoint(unit.id, local.serverVersion ?? 0)
          .then((res) => {
            serverVersionRef.current = res.version
            queryClient.setQueryData(unitCheckpointQueryKey(userId, languageCode, unit.id), res)
            if (res.applied || (res.passed && !res.checkpoint)) {
              clearLessonCheckpoint({ userId, languageCode, unitId: unit.id })
            } else if (res.conflict) {
              applyRemoteStateRef.current(res)
            }
          })
          .catch(() => {})
        return
      }
      if (local?.dirty && hasResumableLessonProgress(local)) {
        void flushRemoteCheckpoint(local)
      }
    }
    window.addEventListener('pagehide', flush)
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisibility)
    const unsubNative = isNativePlatform()
      ? subscribeAppVisibility((active) => {
          if (!active) flush()
        })
      : null
    return () => {
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisibility)
      unsubNative?.()
    }
  }, [userId, languageCode, courseId, unit.id, queryClient, flushImmediate, flushRemoteCheckpoint])

  useEffect(() => {
    if (step === 'results') return
    return registerActiveSessionGuard(() => ({
      title: t('native.leave.title'),
      message: t('native.leave.lesson'),
      confirmLabel: t('native.leave.confirm'),
      cancelLabel: t('native.leave.stay'),
      onConfirmLeave: () => {
        flushImmediate()
        onExit()
      },
    }))
  }, [step, onExit, t, flushImmediate])

  // Opening the lesson starts the unit on the server (idempotent) so progress and vocabulary are recorded.
  useEffect(() => {
    if (started.current) return
    started.current = true
    startPromiseRef.current = learn.start(unit.id).then(refresh).catch(() => { /* the lesson still works; answers will surface real errors */ })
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

  const advance = () => {
    const nextIdx = Math.min(stepIndex + 1, steps.length - 1)
    setStepIndex(nextIdx)
  }
  const stageName = t(`lesson.stage.${step}` as const)

  if (step === 'practice') {
    return (
      <div className="container lesson-wrap">
        <QuestionRunner
          key={`practice-${runnerResetKey}`}
          title={t('lesson.practiceTitle', { unit: unit.title })}
          questions={practice}
          initialCheckpoint={practiceCp}
          onCheckpointChange={setPracticeCp}
          onExit={() => { flushImmediate(); onExit() }}
          onFinish={(s) => {
            setSummary(s)
            setPracticeCp(null)
            advance()
          }}
        />
      </div>
    )
  }

  return (
    <div className="container lesson-wrap">
      <header className="runner-top">
        <button type="button" className="icon-btn" onClick={() => { flushImmediate(); onExit() }} aria-label={t('lesson.leave')}>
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
      {step === 'vocab' && <VocabStep unit={unit} index={vocabIndex} onIndexChange={setVocabIndex} onNext={advance} />}
      {step === 'speak' && (
        <SpeakStep
          unit={unit}
          started={speakStarted}
          onStartedChange={setSpeakStarted}
          phraseIndex={speakIndex}
          onPhraseIndexChange={setSpeakIndex}
          onNext={advance}
        />
      )}
      {step === 'sentences' && <SentenceStep unit={unit} onNext={advance} />}
      {step === 'challenge' && (
        <ChallengeStep
          key={`challenge-${runnerResetKey}`}
          unit={unit}
          questions={challenge}
          checkpoint={challengeCp}
          onCheckpointChange={setChallengeCp}
          onResult={(r) => {
            setResult(r)
            setChallengeCp(null)
            if (r.passed) {
              serverVersionRef.current += 1
              play('complete')
            } else {
              serverVersionRef.current += 1
              play('wrong')
            }
            refresh()
            advance()
          }}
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
          onRetryChallenge={() => {
            setResult(null)
            setChallengeCp({ started: false, index: 0, answers: {} })
            setStepIndex(steps.indexOf('challenge'))
          }}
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

function VocabStep({
  unit,
  index,
  onIndexChange,
  onNext,
}: {
  unit: UnitDetail
  index: number
  onIndexChange: (index: number) => void
  onNext: () => void
}) {
  const { t } = useI18n()
  const lang = useLearningLanguage()
  const i = Math.max(0, Math.min(index, unit.vocabulary.length - 1))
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
        <button type="button" className="btn btn-soft" onClick={() => onIndexChange(i - 1)} disabled={i === 0}>
          <ArrowLeft size={18} aria-hidden /> {t('common.back')}
        </button>
        <button type="button" className="btn btn-go" onClick={() => (last ? onNext() : onIndexChange(i + 1))}>
          {last ? t('lesson.toSpeak') : t('lesson.nextWord')} <ArrowRight size={18} aria-hidden />
        </button>
      </div>
    </section>
  )
}

/** The "Say it" stage: up to three of the unit's own sentences, drilled out loud (see SpeakDrill for what it does and does not do). */
function SpeakStep({
  unit,
  started,
  onStartedChange,
  phraseIndex,
  onPhraseIndexChange,
  onNext,
}: {
  unit: UnitDetail
  started: boolean
  onStartedChange: (started: boolean) => void
  phraseIndex: number
  onPhraseIndexChange: (idx: number) => void
  onNext: () => void
}) {
  const { t } = useI18n()
  const lang = useLearningLanguage()
  const phrases = useMemo<DrillPhrase[]>(
    () => unit.sentences.slice(0, 3).map((s) => ({ text: s.text, meaning: s.translation, meaningIsFallback: s.is_fallback })),
    [unit.sentences],
  )
  if (!started) {
    return (
      <motion.section className="panel reward-panel" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <Mascot mood="speaking" size={130} float />
        <h1 className="lesson-title">{t('drill.title')}</h1>
        <p className="lead">{t('drill.intro')}</p>
        <div className="step-actions">
          <button type="button" className="btn btn-go btn-lg" onClick={() => onStartedChange(true)}><Mic size={20} aria-hidden /> {t('drill.title')}</button>
          <button type="button" className="btn btn-ghost" onClick={onNext}>{t('drill.skip')}</button>
        </div>
      </motion.section>
    )
  }
  return <SpeakDrill phrases={phrases} lang={lang} initialIndex={phraseIndex} onIndexChange={onPhraseIndexChange} onDone={onNext} />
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

function ChallengeStep({
  unit,
  questions,
  checkpoint,
  onCheckpointChange,
  onResult,
}: {
  unit: UnitDetail
  questions: QuestionOut[]
  checkpoint: ChallengeCheckpoint | null
  onCheckpointChange: (cp: ChallengeCheckpoint) => void
  onResult: (r: ChallengeResult) => void
}) {
  const { t } = useI18n()
  const [started, setStarted] = useState(() => Boolean(checkpoint?.started))
  const [index, setIndex] = useState(() => Math.max(0, Math.min(checkpoint?.index ?? 0, Math.max(0, questions.length - 1))))
  const [answers, setAnswers] = useState<Record<string, AnswerPayload | null>>(() => checkpoint?.answers ?? {})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const attemptId = useRef(newId())

  const updateChallenge = (nextStarted: boolean, nextIndex: number, nextAnswers: Record<string, AnswerPayload | null>) => {
    onCheckpointChange({ started: nextStarted, index: nextIndex, answers: nextAnswers })
  }

  if (!started) {
    return (
      <motion.section className="panel reward-panel challenge-intro" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <Mascot mood="thinking" size={130} float />
        <h1 className="lesson-title">{t('lesson.challenge.title')}</h1>
        <p className="lead">{t('lesson.challenge.lead', { n: questions.length, percent: unit.pass_threshold_percent })}</p>
        <p className="muted">{t('lesson.challenge.private')}</p>
        <button
          type="button"
          className="btn btn-go btn-lg"
          onClick={() => {
            setStarted(true)
            updateChallenge(true, index, answers)
          }}
        >
          {t('lesson.challenge.begin')}
        </button>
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
    <section className="challenge-active">
      <ProgressBar tone="gold" value={((index + 1) / questions.length) * 100} label={t('lesson.challenge.question', { n: index + 1, total: questions.length })} />
      <p className="muted small">{t('lesson.challenge.question', { n: index + 1, total: questions.length })}</p>
      <div className="card paper-stage">
        <QuestionInput
          question={q}
          answer={answer}
          onAnswer={(a) => {
            const nextAnswers = { ...answers, [q.id]: a }
            setAnswers(nextAnswers)
            updateChallenge(true, index, nextAnswers)
          }}
          disabled={busy}
        />
      </div>
      {error && <div className="notice notice-error" role="alert"><span>{error.message}</span></div>}
      <div className="step-actions">
        <button
          type="button"
          className="btn btn-soft"
          disabled={index === 0 || busy}
          onClick={() => {
            const prevIdx = Math.max(0, index - 1)
            setIndex(prevIdx)
            updateChallenge(true, prevIdx, answers)
          }}
        >
          <ArrowLeft size={18} aria-hidden /> {t('common.back')}
        </button>
        {last ? (
          <button type="button" className="btn btn-gold" disabled={busy || !questions.every((x) => isAnswerReady(x, answers[x.id] ?? null))} onClick={() => void submit()}>
            <Trophy size={18} aria-hidden /> {busy ? t('lesson.challenge.scoring') : error ? t('lesson.challenge.resubmit') : t('lesson.challenge.finish')}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-go"
            disabled={!isAnswerReady(q, answer)}
            onClick={() => {
              const nextIdx = Math.min(questions.length - 1, index + 1)
              setIndex(nextIdx)
              updateChallenge(true, nextIdx, answers)
            }}
          >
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

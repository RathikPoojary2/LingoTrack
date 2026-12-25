import { useEffect, useMemo, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { learn } from '../../api/endpoints'
import type {
  AnswerPayload,
  AnswerResult,
  CheckpointStage,
  CheckpointStateOut,
  LessonCheckpointPayload,
  QuestionOut,
  UnitDetail,
} from '../../api/types'
import type { RunnerSummary } from '../exercises/QuestionRunner'

export type LessonStage = CheckpointStage | 'results'

export interface RunnerFeedbackCheckpoint {
  questionId: string
  submissionId?: string | null
  answer: AnswerPayload
  result: AnswerResult
}

export interface RunnerCheckpoint {
  index: number
  xp: number
  correctIds: string[]
  eliminatedByQuestion: Record<string, string[]>
  feedback: RunnerFeedbackCheckpoint | null
}

export interface ChallengeCheckpoint {
  started: boolean
  index: number
  answers: Record<string, AnswerPayload | null>
}

export interface LessonCheckpoint {
  version: 1
  serverVersion?: number
  userId: string
  unitId: string
  sectionId: string
  languageCode: string
  courseId: string | null
  step: LessonStage
  vocabIndex: number
  speakStarted: boolean
  speakIndex: number
  practice: RunnerCheckpoint | null
  practiceSummary: RunnerSummary | null
  challenge: ChallengeCheckpoint | null
  updatedAt: number
  dirty?: boolean
  pendingReset?: boolean
}

export interface PracticeCheckpoint {
  version: 1
  userId: string
  languageCode: string
  category: string
  questions: QuestionOut[]
  runner: RunnerCheckpoint
  updatedAt: number
}

export interface RevisionCheckpoint {
  version: 1
  userId: string
  languageCode: string
  questionIds: string[]
  runner: RunnerCheckpoint
  updatedAt: number
}

const LESSON_PREFIX = 'lingotrack.lesson.v1'
const PRACTICE_PREFIX = 'lingotrack.practice.v1'
const REVISION_PREFIX = 'lingotrack.revision.v1'

function safeGetStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

function readJson<T>(key: string): T | null {
  const storage = safeGetStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): void {
  const storage = safeGetStorage()
  if (!storage) return
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    /* ignore quota or private-mode storage errors cleanly */
  }
}

function removeKey(key: string): void {
  const storage = safeGetStorage()
  if (!storage) return
  try {
    storage.removeItem(key)
  } catch {
    /* ignore */
  }
}

export function lessonCheckpointKey(userId: string, languageCode: string, unitId: string): string {
  return `${LESSON_PREFIX}:${userId}:${languageCode}:${unitId}`
}

export function readLessonCheckpoint(params: {
  userId?: string | null
  languageCode?: string | null
  unitId?: string | null
  courseId?: string | null
}): LessonCheckpoint | null {
  if (!params.userId || !params.languageCode || !params.unitId) return null
  const saved = readJson<LessonCheckpoint>(lessonCheckpointKey(params.userId, params.languageCode, params.unitId))
  if (!saved || saved.version !== 1) return null
  if (saved.userId !== params.userId || saved.languageCode !== params.languageCode || saved.unitId !== params.unitId) {
    return null
  }
  if (params.courseId && saved.courseId && saved.courseId !== params.courseId) {
    return null
  }
  return saved
}

export function writeLessonCheckpoint(checkpoint: LessonCheckpoint): void {
  if (!checkpoint.userId || !checkpoint.languageCode || !checkpoint.unitId) return
  writeJson(lessonCheckpointKey(checkpoint.userId, checkpoint.languageCode, checkpoint.unitId), checkpoint)
}

export function clearLessonCheckpoint(params: {
  userId?: string | null
  languageCode?: string | null
  unitId?: string | null
}): void {
  if (!params.userId || !params.languageCode || !params.unitId) return
  removeKey(lessonCheckpointKey(params.userId, params.languageCode, params.unitId))
}

export function hasResumableLessonProgress(cp: LessonCheckpoint | null): boolean {
  if (!cp || cp.pendingReset) return false
  if (cp.step === 'results') return false
  return (
    cp.step !== 'intro' ||
    cp.vocabIndex > 0 ||
    cp.speakStarted ||
    cp.practice !== null ||
    cp.challenge !== null
  )
}

export function markLessonRestartPending(params: {
  userId?: string | null
  languageCode?: string | null
  unitId?: string | null
  sectionId?: string | null
  courseId?: string | null
  serverVersion?: number
}): void {
  if (!params.userId || !params.languageCode || !params.unitId) return
  const existing = readLessonCheckpoint(params)
  writeLessonCheckpoint({
    version: 1,
    serverVersion: Math.max(params.serverVersion ?? 0, existing?.serverVersion ?? 0),
    userId: params.userId,
    unitId: params.unitId,
    sectionId: params.sectionId ?? existing?.sectionId ?? '',
    languageCode: params.languageCode,
    courseId: params.courseId ?? existing?.courseId ?? null,
    step: 'intro',
    vocabIndex: 0,
    speakStarted: false,
    speakIndex: 0,
    practice: null,
    practiceSummary: null,
    challenge: null,
    updatedAt: Date.now(),
    dirty: false,
    pendingReset: true,
  })
}

export function toServerCheckpointPayload(cp: LessonCheckpoint): LessonCheckpointPayload | null {
  if (cp.step === 'results' || cp.pendingReset) return null
  const challengeAnswers: Record<string, AnswerPayload> = {}
  if (cp.challenge?.answers) {
    for (const [qid, ans] of Object.entries(cp.challenge.answers)) {
      if (ans) challengeAnswers[qid] = ans
    }
  }
  return {
    step: cp.step,
    vocab_index: Math.max(0, cp.vocabIndex),
    speak_started: Boolean(cp.speakStarted),
    speak_index: Math.max(0, cp.speakIndex),
    practice: cp.practice
      ? {
          index: Math.max(0, cp.practice.index),
          xp: Math.max(0, cp.practice.xp),
          correct_ids: cp.practice.correctIds,
          eliminated_by_question: cp.practice.eliminatedByQuestion,
          last_submission_id: cp.practice.feedback?.submissionId ?? null,
        }
      : null,
    practice_summary: cp.practiceSummary
      ? {
          total: cp.practiceSummary.total,
          correct: cp.practiceSummary.correct,
          xp: cp.practiceSummary.xp,
        }
      : null,
    challenge: cp.challenge
      ? {
          started: Boolean(cp.challenge.started),
          index: Math.max(0, cp.challenge.index),
          answers: challengeAnswers,
        }
      : null,
  }
}

export function fromServerCheckpoint(
  remote: CheckpointStateOut,
  params: { userId: string; sectionId: string },
): LessonCheckpoint | null {
  if (!remote.checkpoint) return null
  const cp = remote.checkpoint
  return {
    version: 1,
    serverVersion: remote.version,
    userId: params.userId,
    unitId: remote.unit_id,
    sectionId: params.sectionId,
    languageCode: remote.language_code,
    courseId: remote.course_id,
    step: cp.step,
    vocabIndex: cp.vocab_index,
    speakStarted: cp.speak_started,
    speakIndex: cp.speak_index,
    practice: cp.practice
      ? {
          index: cp.practice.index,
          xp: cp.practice.xp,
          correctIds: cp.practice.correct_ids,
          eliminatedByQuestion: cp.practice.eliminated_by_question,
          feedback: cp.practice.feedback
            ? {
                questionId: cp.practice.feedback.question_id,
                submissionId: cp.practice.feedback.submission_id,
                answer: cp.practice.feedback.answer,
                result: cp.practice.feedback.result,
              }
            : null,
        }
      : null,
    practiceSummary: cp.practice_summary,
    challenge: cp.challenge
      ? {
          started: cp.challenge.started,
          index: cp.challenge.index,
          answers: cp.challenge.answers,
        }
      : null,
    updatedAt: remote.updated_at ? Date.parse(remote.updated_at) || Date.now() : Date.now(),
    dirty: false,
    pendingReset: false,
  }
}

export type ReconcileAction = 'adopt_remote' | 'push_local' | 'push_reset' | 'clear_local' | 'none'

export function reconcileRemoteCheckpoint(
  local: LessonCheckpoint | null,
  remote: CheckpointStateOut,
  params: { userId: string; sectionId: string },
): { action: ReconcileAction; effective: LessonCheckpoint | null } {
  if (remote.passed && !remote.checkpoint) {
    return { action: local ? 'clear_local' : 'none', effective: null }
  }
  if (local?.pendingReset) {
    if (remote.version > (local.serverVersion ?? 0) && remote.checkpoint) {
      return { action: 'adopt_remote', effective: fromServerCheckpoint(remote, params) }
    }
    return { action: 'push_reset', effective: null }
  }
  const localVersion = local?.serverVersion ?? 0
  if (remote.version > localVersion) {
    if (!remote.checkpoint) {
      return { action: local ? 'clear_local' : 'none', effective: null }
    }
    return { action: 'adopt_remote', effective: fromServerCheckpoint(remote, params) }
  }
  if (local?.dirty && remote.version === localVersion && hasResumableLessonProgress(local)) {
    return { action: 'push_local', effective: local }
  }
  if (!local && remote.checkpoint) {
    return { action: 'adopt_remote', effective: fromServerCheckpoint(remote, params) }
  }
  return { action: 'none', effective: local }
}

export async function fetchRemoteCheckpointSafe(unitId: string): Promise<CheckpointStateOut | null> {
  try {
    return await learn.getCheckpoint(unitId)
  } catch {
    return null
  }
}

export function unitCheckpointQueryKey(
  userId?: string | null,
  languageCode?: string | null,
  unitId?: string | null,
) {
  return ['unit-checkpoint', userId ?? '', languageCode ?? '', unitId ?? ''] as const
}

/**
 * Reconciles localStorage checkpoint fallback with the authenticated backend checkpoint
 * so cross-device progress, restarts and completions appear immediately on Dashboard & UnitOverview.
 */
export function useSyncedLessonCheckpoint(params: {
  userId?: string | null
  languageCode?: string | null
  unitId?: string | null
  sectionId?: string | null
  courseId?: string | null
  enabled?: boolean
}): LessonCheckpoint | null {
  const { userId, languageCode, unitId, sectionId, courseId, enabled = true } = params
  const queryClient = useQueryClient()
  const active = Boolean(enabled && userId && languageCode && unitId)

  const localCp = readLessonCheckpoint({ userId, languageCode, unitId, courseId })

  const remoteQ = useQuery({
    queryKey: unitCheckpointQueryKey(userId, languageCode, unitId),
    queryFn: () => fetchRemoteCheckpointSafe(unitId!),
    enabled: active,
    retry: false,
    staleTime: 10_000,
  })

  const reconciled = useMemo(() => {
    if (!userId || !remoteQ.data) return { action: 'none' as ReconcileAction, effective: localCp }
    return reconcileRemoteCheckpoint(localCp, remoteQ.data, {
      userId,
      sectionId: sectionId ?? localCp?.sectionId ?? '',
    })
  }, [userId, localCp, remoteQ.data, sectionId])

  const pushedRef = useRef<string>('')
  useEffect(() => {
    if (!active || !userId || !languageCode || !unitId || !remoteQ.data) return
    const { action, effective } = reconciled
    const stamp = `${action}:${remoteQ.data.version}:${localCp?.updatedAt ?? 0}`
    if (action === 'clear_local') {
      clearLessonCheckpoint({ userId, languageCode, unitId })
      return
    }
    if (action === 'adopt_remote' && effective) {
      writeLessonCheckpoint(effective)
      return
    }
    if (action === 'push_reset' && pushedRef.current !== stamp) {
      pushedRef.current = stamp
      void learn
        .resetCheckpoint(unitId, localCp?.serverVersion ?? 0)
        .then((res) => {
          queryClient.setQueryData(unitCheckpointQueryKey(userId, languageCode, unitId), res)
          if (res.applied || (res.passed && !res.checkpoint)) {
            clearLessonCheckpoint({ userId, languageCode, unitId })
          } else if (res.checkpoint) {
            const adopted = fromServerCheckpoint(res, {
              userId,
              sectionId: sectionId ?? localCp?.sectionId ?? '',
            })
            if (adopted) writeLessonCheckpoint(adopted)
          }
        })
        .catch(() => {})
      return
    }
    if (action === 'push_local' && localCp && pushedRef.current !== stamp) {
      const payload = toServerCheckpointPayload(localCp)
      if (!payload) return
      pushedRef.current = stamp
      void learn
        .start(unitId)
        .catch(() => {})
        .then(() => learn.saveCheckpoint(unitId, { base_version: remoteQ.data!.version, checkpoint: payload }))
        .then((res) => {
          queryClient.setQueryData(unitCheckpointQueryKey(userId, languageCode, unitId), res)
          if (res.applied) {
            writeLessonCheckpoint({ ...localCp, serverVersion: res.version, dirty: false })
          } else if (res.passed && !res.checkpoint) {
            clearLessonCheckpoint({ userId, languageCode, unitId })
          } else if (res.checkpoint) {
            const adopted = fromServerCheckpoint(res, {
              userId,
              sectionId: sectionId ?? localCp.sectionId,
            })
            if (adopted) writeLessonCheckpoint(adopted)
          }
        })
        .catch(() => {})
    }
  }, [active, userId, languageCode, unitId, sectionId, remoteQ.data, reconciled, localCp, queryClient])

  return remoteQ.data ? reconciled.effective : localCp
}

/** Ensures a restored QuestionRunner checkpoint matches the current published question list without leaking invalid IDs. */
export function sanitizeRunnerCheckpoint(saved: RunnerCheckpoint | null | undefined, questions: QuestionOut[]): RunnerCheckpoint | null {
  if (!saved || !questions.length) return null
  const qById = new Map(questions.map((q) => [q.id, q]))
  const clampedIndex = Math.max(0, Math.min(saved.index ?? 0, questions.length - 1))
  const currentQuestion = questions[clampedIndex]
  const correctIds = Array.isArray(saved.correctIds) ? saved.correctIds.filter((id) => qById.has(id)) : []

  const eliminatedByQuestion: Record<string, string[]> = {}
  if (saved.eliminatedByQuestion && typeof saved.eliminatedByQuestion === 'object') {
    for (const [qid, optIds] of Object.entries(saved.eliminatedByQuestion)) {
      const q = qById.get(qid)
      if (!q || !Array.isArray(optIds)) continue
      const validOpts = new Set(q.options.map((o) => o.id))
      const filtered = optIds.filter((oid) => typeof oid === 'string' && validOpts.has(oid))
      if (filtered.length > 0) eliminatedByQuestion[qid] = filtered
    }
  }

  let feedback: RunnerFeedbackCheckpoint | null = null
  if (
    saved.feedback &&
    currentQuestion &&
    saved.feedback.questionId === currentQuestion.id &&
    saved.feedback.result &&
    (saved.feedback.result.result === 'correct' || saved.feedback.result.result === 'incorrect')
  ) {
    feedback = saved.feedback
  }

  return {
    index: clampedIndex,
    xp: typeof saved.xp === 'number' && saved.xp >= 0 ? saved.xp : 0,
    correctIds,
    eliminatedByQuestion,
    feedback,
  }
}

export function sanitizeChallengeCheckpoint(
  saved: ChallengeCheckpoint | null | undefined,
  questions: QuestionOut[],
): ChallengeCheckpoint | null {
  if (!saved || !questions.length) return null
  const validIds = new Set(questions.map((q) => q.id))
  const answers: Record<string, AnswerPayload | null> = {}
  if (saved.answers && typeof saved.answers === 'object') {
    for (const [qid, ans] of Object.entries(saved.answers)) {
      if (validIds.has(qid) && ans) answers[qid] = ans
    }
  }
  return {
    started: Boolean(saved.started),
    index: Math.max(0, Math.min(saved.index ?? 0, questions.length - 1)),
    answers,
  }
}

/** Resolves the safe starting step index inside `steps` for a restored checkpoint (clamped and validated). */
export function resolveResumedStepIndex(
  saved: LessonCheckpoint | null,
  steps: LessonStage[],
  unit: Pick<UnitDetail, 'vocabulary' | 'sentences'>,
): number {
  if (!saved || !hasResumableLessonProgress(saved)) return 0
  const idx = steps.indexOf(saved.step)
  if (idx >= 0) return idx
  // If unit composition changed on the server, fall back gracefully to the nearest valid assignment/step.
  if (saved.step === 'practice' && steps.includes('challenge')) return steps.indexOf('challenge')
  if ((saved.step === 'vocab' || saved.step === 'speak' || saved.step === 'sentences') && !unit.sentences.length) {
    const fallback = steps.indexOf('practice')
    if (fallback >= 0) return fallback
  }
  return 0
}

export function practiceCheckpointKey(userId: string, languageCode: string, category: string): string {
  return `${PRACTICE_PREFIX}:${userId}:${languageCode}:${category}`
}

export function readPracticeCheckpoint(params: {
  userId?: string | null
  languageCode?: string | null
  category?: string | null
}): PracticeCheckpoint | null {
  if (!params.userId || !params.languageCode || !params.category) return null
  const saved = readJson<PracticeCheckpoint>(practiceCheckpointKey(params.userId, params.languageCode, params.category))
  if (!saved || saved.version !== 1) return null
  if (
    saved.userId !== params.userId ||
    saved.languageCode !== params.languageCode ||
    saved.category !== params.category ||
    !Array.isArray(saved.questions) ||
    saved.questions.length === 0
  ) {
    return null
  }
  return saved
}

export function writePracticeCheckpoint(cp: PracticeCheckpoint): void {
  if (!cp.userId || !cp.languageCode || !cp.category) return
  writeJson(practiceCheckpointKey(cp.userId, cp.languageCode, cp.category), cp)
}

export function clearPracticeCheckpoint(params: {
  userId?: string | null
  languageCode?: string | null
  category?: string | null
}): void {
  if (!params.userId || !params.languageCode || !params.category) return
  removeKey(practiceCheckpointKey(params.userId, params.languageCode, params.category))
}

export function revisionCheckpointKey(userId: string, languageCode: string): string {
  return `${REVISION_PREFIX}:${userId}:${languageCode}`
}

export function readRevisionCheckpoint(params: {
  userId?: string | null
  languageCode?: string | null
}): RevisionCheckpoint | null {
  if (!params.userId || !params.languageCode) return null
  const saved = readJson<RevisionCheckpoint>(revisionCheckpointKey(params.userId, params.languageCode))
  if (!saved || saved.version !== 1) return null
  if (saved.userId !== params.userId || saved.languageCode !== params.languageCode || !Array.isArray(saved.questionIds)) {
    return null
  }
  return saved
}

export function writeRevisionCheckpoint(cp: RevisionCheckpoint): void {
  if (!cp.userId || !cp.languageCode) return
  writeJson(revisionCheckpointKey(cp.userId, cp.languageCode), cp)
}

export function clearRevisionCheckpoint(params: { userId?: string | null; languageCode?: string | null }): void {
  if (!params.userId || !params.languageCode) return
  removeKey(revisionCheckpointKey(params.userId, params.languageCode))
}

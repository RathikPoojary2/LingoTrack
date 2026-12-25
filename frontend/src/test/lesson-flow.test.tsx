import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import Dashboard from '../features/app/Dashboard'
import LessonPlayer from '../features/learn/LessonPlayer'
import UnitOverview from '../features/learn/UnitOverview'
import { writeLessonCheckpoint } from '../features/learn/lessonCheckpoint'
import { learner, mockApi, renderApp, type Handler } from './utils'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())

const opt = (id: string, text: string) => ({ id, text, image_ref: null, audio_ref: null, side: null })
const q = (id: string, prompt: string, challenge: boolean) => ({
  id, type: 'multiple_choice', prompt, hint: null, prompt_image_ref: null, prompt_audio_ref: null, difficulty: 1,
  is_challenge: challenge, text_language_code: 'de', is_fallback: false, options: [opt(`${id}-a`, 'Right'), opt(`${id}-b`, 'Wrong')],
})
const unit = {
  id: 'u1', slug: 'greetings', title: 'Greetings', goal: 'Say hello', illustration_ref: null, sort_order: 1, is_locked: false,
  status: 'available', section_id: 's1', intro: 'Welcome to greetings.', pass_threshold_percent: 70, challenge_question_count: 1,
  vocabulary: [{ id: 'v1', word: 'Hallo', pronunciation: null, image_ref: null, audio_ref: null, meaning: 'Hello', meaning_language: 'en', is_fallback: false }],
  sentences: [{ id: 's1', text: 'Hallo, ich bin Anna.', audio_ref: null, translation: 'Hello, I am Anna.', translation_language: 'en', is_fallback: false }],
}
const progressRow = { unit_id: 'u1', slug: 'greetings', title: 'Greetings', section_id: 's1', section_title: 'Foundation', status: 'in_progress', is_locked: false, passed: false, attempts_count: 0, last_score: null, challenge_question_count: 1 }

function routes(extra: Record<string, Handler> = {}, challengeQuestions = [q('c1', 'Challenge question', true)]) {
  return {
    'GET /units/u1': () => ({ json: unit }),
    'GET /units/u1/questions': ({ url }: { url: URL }) => ({ json: url.searchParams.get('challenge') === 'true' ? challengeQuestions : [q('p1', 'Practice question', false)] }),
    'POST /units/u1/start': () => ({ json: progressRow }),
    'GET /settings': () => ({ json: { account: { name: 'T', email: 't@example.com', picture_url: null }, interface_language: { code: 'en', name: 'English', native_name: 'English' }, learning_language: { code: 'de', name: 'German', native_name: 'Deutsch' }, level: 'A1', daily_goal_xp: 20, notifications_enabled: true } }),
    'POST /questions/p1/answer': () => ({ json: { result: 'correct', explanation: null, xp_awarded: 5, attempt_number: 1 } }),
    ...extra,
  }
}

const pick = (text: string) => screen.getByRole('radio', { name: new RegExp(`: ${text}$`) })

const Tree = () => (
  <Routes>
    <Route path="/app/learn/unit/:unitId/lesson" element={<LessonPlayer />} />
    <Route path="*" element={<p>left the lesson</p>} />
  </Routes>
)

async function toChallenge() {
  await userEvent.click(await screen.findByRole('button', { name: /continue/i })) // intro
  expect(screen.getByText('Hallo')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /next: say it/i }))
  await userEvent.click(await screen.findByRole('button', { name: /skip speaking/i }))
  expect(screen.getByText('Hallo, ich bin Anna.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /start practice/i }))
  await userEvent.click(await screen.findByRole('radio', { name: /: Right$/ }))
  await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
  expect(await screen.findByText('Excellent!')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /complete/i }))
  await userEvent.click(await screen.findByRole('button', { name: /begin challenge/i }))
}

describe('lesson player', () => {
  it('walks intro, words, sentences, practice and a failed challenge without revealing answers', async () => {
    const failed = { attempt_number: 1, correct_count: 0, total_count: 1, percent: 0, passed: false, pass_threshold_percent: 70, xp_awarded: 0, next_unit: null, results: null }
    const { calls } = mockApi(routes({ 'POST /units/u1/challenge': () => ({ json: failed }) }))
    renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson' })
    await toChallenge()
    await userEvent.click(pick('Wrong'))
    await userEvent.click(screen.getByRole('button', { name: /finish challenge/i }))
    expect(await screen.findByText('Not quite yet')).toBeInTheDocument()
    expect(screen.getByText(/you need 70% to pass/i)).toBeInTheDocument()
    expect(screen.queryByLabelText('Your answers')).not.toBeInTheDocument() // no per-question marks after a failed try
    expect(calls.some((c) => c.path === '/units/u1/start')).toBe(true)

    await userEvent.click(screen.getByRole('button', { name: /retake challenge/i }))
    await userEvent.click(await screen.findByRole('button', { name: /begin challenge/i }))
    await userEvent.click(pick('Right'))
    await userEvent.click(screen.getByRole('button', { name: /finish challenge/i }))
    await screen.findByText('Not quite yet')
    const attempts = calls.filter((c) => c.path === '/units/u1/challenge').map((c) => (c.body as { attempt_id: string }).attempt_id)
    expect(attempts).toHaveLength(2)
    expect(attempts[0]).not.toBe(attempts[1]) // a retake is a new attempt
  })

  it('celebrates a pass, shows per-question results and offers the next unit', async () => {
    const passed = {
      attempt_number: 1, correct_count: 1, total_count: 1, percent: 100, passed: true, pass_threshold_percent: 70, xp_awarded: 25,
      next_unit: { id: 'u2', title: 'Introductions' }, results: [{ question_id: 'c1', result: 'correct', explanation: 'Well done' }],
    }
    mockApi(routes({ 'POST /units/u1/challenge': () => ({ json: passed }) }))
    renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson' })
    await toChallenge()
    await userEvent.click(pick('Right'))
    await userEvent.click(screen.getByRole('button', { name: /finish challenge/i }))
    expect(await screen.findByText('Unit Complete')).toBeInTheDocument()
    expect(screen.getByLabelText('Your answers')).toBeInTheDocument()
    expect(screen.getByText('Well done')).toBeInTheDocument()
    expect(screen.getByText(/\+30 XP this lesson/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /next: introductions/i })).toHaveAttribute('href', '/app/learn/unit/u2')
  })

  it('keeps the challenge retry-safe: a failed submit can be sent again with the same attempt id', async () => {
    let n = 0
    const failed = { attempt_number: 1, correct_count: 0, total_count: 1, percent: 0, passed: false, pass_threshold_percent: 70, xp_awarded: 0, next_unit: null, results: null }
    const { calls } = mockApi(routes({ 'POST /units/u1/challenge': () => (++n === 1 ? { status: 503, json: { detail: 'Service temporarily unavailable' } } : { json: failed }) }))
    renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson' })
    await toChallenge()
    await userEvent.click(pick('Right'))
    await userEvent.click(screen.getByRole('button', { name: /finish challenge/i }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /try submitting again/i }))
    await screen.findByText('Not quite yet')
    const ids = calls.filter((c) => c.path === '/units/u1/challenge').map((c) => (c.body as { attempt_id: string }).attempt_id)
    expect(ids[0]).toBe(ids[1])
  })

  it('completes a unit without a challenge through POST /complete', async () => {
    const { calls } = mockApi(routes({ 'POST /units/u1/complete': () => ({ json: { ...progressRow, status: 'completed', passed: true } }) }, []))
    renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson' })
    await userEvent.click(await screen.findByRole('button', { name: /continue/i }))
    await userEvent.click(screen.getByRole('button', { name: /next: say it/i }))
  await userEvent.click(await screen.findByRole('button', { name: /skip speaking/i }))
    await userEvent.click(screen.getByRole('button', { name: /start practice/i }))
    await userEvent.click(await screen.findByRole('radio', { name: /: Right$/ }))
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    await userEvent.click(await screen.findByRole('button', { name: /complete/i }))
    expect(await screen.findByText('Unit Complete')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST' && c.path === '/units/u1/complete')).toBe(true)
    expect(calls.some((c) => c.path === '/units/u1/challenge')).toBe(false)
  })

  it('explains a locked unit instead of crashing', async () => {
    mockApi({
      'GET /units/u1': () => ({ status: 403, json: { detail: 'Unit is locked' } }),
      'GET /units/u1/questions': () => ({ status: 403, json: { detail: 'Unit is locked' } }),
    })
    renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson' })
    expect(await screen.findByText(/still locked/i)).toBeInTheDocument()
  })

  it('persists mid-lesson progress through the assignment and resumes after app reopen without duplicate XP', async () => {
    const q1 = q('p1', 'Practice 1', false)
    const q2 = q('p2', 'Practice 2', false)
    const c1 = q('c1', 'Challenge 1', true)
    const c2 = q('c2', 'Challenge 2', true)
    const authRoutes = routes(
      {
        'GET /auth/me': () => ({ json: learner }),
        'GET /courses': () => ({ json: [{ id: 'c1', title: 'German', level: 'A1', language: { code: 'de', name: 'German', native_name: 'Deutsch' } }] }),
        'GET /units/u1/questions': ({ url }: { url: URL }) => ({
          json: url.searchParams.get('challenge') === 'true' ? [c1, c2] : [q1, q2],
        }),
        'POST /questions/p2/answer': () => ({ json: { result: 'correct', explanation: null, xp_awarded: 5, attempt_number: 1 } }),
        'GET /progress': () => ({ json: { courses: [] } }),
      },
    )
    const { calls } = mockApi(authRoutes)

    // Session 1: complete learning portion, answer Practice 1 -> advance to Practice 2 -> exit before finishing.
    const first = renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson', withAuth: true })
    await userEvent.click(await screen.findByRole('button', { name: /continue/i }))
    await userEvent.click(screen.getByRole('button', { name: /next: say it/i }))
    await userEvent.click(await screen.findByRole('button', { name: /skip speaking/i }))
    await userEvent.click(screen.getByRole('button', { name: /start practice/i }))
    await userEvent.click(await screen.findByRole('radio', { name: /: Right$/ }))
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    await userEvent.click(await screen.findByRole('button', { name: /continue/i }))
    expect(await screen.findByText('Practice 2')).toBeInTheDocument()
    first.unmount()

    // Session 2 (app reopened): resumes directly on Practice 2 without re-asking Practice 1 or Restarting from intro.
    mockApi(authRoutes)
    const second = renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson', withAuth: true })
    expect(await screen.findByText('Practice 2')).toBeInTheDocument()
    expect(screen.queryByText('Welcome to greetings.')).not.toBeInTheDocument()

    // Finish Practice 2, enter Challenge, answer Q1 -> exit before finishing Challenge.
    await userEvent.click(screen.getByRole('radio', { name: /: Right$/ }))
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    await userEvent.click(await screen.findByRole('button', { name: /complete/i }))
    await userEvent.click(await screen.findByRole('button', { name: /begin challenge/i }))
    expect(await screen.findByText('Challenge 1')).toBeInTheDocument()
    await userEvent.click(pick('Right'))
    await userEvent.click(screen.getByRole('button', { name: /next/i }))
    expect(await screen.findByText('Challenge 2')).toBeInTheDocument()
    second.unmount()

    // Session 3 (app reopened): resumes directly on Challenge 2 with Challenge 1 answer preserved, and completes on submit.
    const { calls: passCalls } = mockApi({
      ...authRoutes,
      'POST /units/u1/challenge': () => ({
        json: {
          attempt_number: 1, correct_count: 2, total_count: 2, percent: 100, passed: true, pass_threshold_percent: 70,
          xp_awarded: 25, next_unit: null, results: [{ question_id: 'c1', result: 'correct', explanation: null }, { question_id: 'c2', result: 'correct', explanation: null }],
        },
      }),
    })
    renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson', withAuth: true })
    expect(await screen.findByText('Challenge 2')).toBeInTheDocument()
    await userEvent.click(pick('Right'))
    await userEvent.click(screen.getByRole('button', { name: /finish challenge/i }))
    expect(await screen.findByText('Unit Complete')).toBeInTheDocument()
    expect(passCalls.some((c) => c.path === '/questions/p1/answer')).toBe(false)
    expect(calls.filter((c) => c.path === '/questions/p1/answer')).toHaveLength(1)
  })

  it('isolates checkpoints per authenticated user and supports Restart from UnitOverview & Dashboard Continue Learning', async () => {
    writeLessonCheckpoint({
      version: 1,
      userId: 'u1',
      unitId: 'u1',
      sectionId: 's1',
      languageCode: 'de',
      courseId: 'c1',
      step: 'challenge',
      vocabIndex: 0,
      speakStarted: false,
      speakIndex: 0,
      practice: null,
      practiceSummary: null,
      challenge: { started: true, index: 0, answers: {} },
      updatedAt: Date.now(),
    })

    // Different signed-in user u2 must NOT see u1's checkpoint and starts cleanly at Briefing.
    mockApi(routes({ 'GET /auth/me': () => ({ json: { ...learner, id: 'u2' } }) }))
    const otherUser = renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson', withAuth: true })
    expect(await screen.findByText('Welcome to greetings.')).toBeInTheDocument()
    otherUser.unmount()

    // For u1, Dashboard Continue Learning points directly to the lesson and shows Resume stage.
    const dashOut = {
      as_of_date: '2026-12-25',
      welcome: { name: 'Test Learner', picture_url: null, interface_language: { code: 'en', name: 'English' }, learning_language: { code: 'de', name: 'German' }, level: 'A1' },
      stats: {
        xp_total: 10, streak: { current: 1, longest: 1, active_today: true, last_active_date: '2026-12-25' },
        daily_goal: { target_xp: 20, earned_today_xp: 10, met: false }, course_progress: { units_completed: 0, units_total: 1, percent: 0 },
      },
      continue_learning: { unit_id: 'u1', unit_title: 'Greetings', section_title: 'Foundation', status: 'in_progress', section_units_completed: 0, section_units_total: 1, section_percent: 0 },
      path_preview: [], revision: { due_count: 0, needs_review_count: 0 }, achievements: { earned_count: 0, total_count: 1, recent: [], next: null },
    }
    mockApi(routes({
      'GET /auth/me': () => ({ json: learner }),
      'GET /dashboard': () => ({ json: dashOut }),
      'GET /courses': () => ({ json: [] }),
      'GET /progress': () => ({ json: { courses: [] } }),
    }))
    const dash = renderApp(<Dashboard />, { route: '/app', withAuth: true })
    expect(await screen.findByText('Resume at: Challenge')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /continue learning/i })).toHaveAttribute('href', '/app/learn/unit/u1/lesson')
    dash.unmount()

    // UnitOverview offers both Resume: Challenge and Restart lesson (?restart=1 clears checkpoint).
    const overview = renderApp(
      <Routes>
        <Route path="/app/learn/unit/:unitId" element={<UnitOverview />} />
        <Route path="/app/learn/unit/:unitId/lesson" element={<LessonPlayer />} />
      </Routes>,
      { route: '/app/learn/unit/u1', withAuth: true },
    )
    expect(await screen.findByRole('link', { name: 'Resume: Challenge' })).toHaveAttribute('href', '/app/learn/unit/u1/lesson')
    await userEvent.click(screen.getByRole('link', { name: 'Restart lesson' }))
    expect(await screen.findByText('Welcome to greetings.')).toBeInTheDocument()
    overview.unmount()
  })

  it('restores cross-device checkpoint from backend, syncs updates, resolves conflicts, syncs Restart and falls back offline', async () => {
    const authRoutes = routes({ 'GET /auth/me': () => ({ json: learner }) }, [q('c1', 'Challenge 1', true), q('c2', 'Challenge 2', true)])

    // 1. Cross-device restore: clean localStorage (new device) adopts server checkpoint on Challenge step.
    mockApi({
      ...authRoutes,
      'GET /units/u1/checkpoint': () => ({
        json: {
          unit_id: 'u1', course_id: 'c1', language_code: 'de', version: 2, updated_at: '2026-12-25T10:00:00Z', passed: false,
          checkpoint: {
            step: 'challenge', vocab_index: 0, speak_started: false, speak_index: 0,
            practice: null, practice_summary: { total: 1, correct: 1, xp: 5 },
            challenge: { started: true, index: 1, answers: { c1: { option_id: 'c1-a' } } },
          },
        },
      }),
    })
    const crossDevice = renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson', withAuth: true })
    expect(await screen.findByText('Challenge 2')).toBeInTheDocument()
    crossDevice.unmount()

    // 2. Restart syncs DELETE /units/u1/checkpoint to backend and clears localStorage.
    localStorage.clear()
    writeLessonCheckpoint({
      version: 1, serverVersion: 2, userId: 'u1', unitId: 'u1', sectionId: 's1', languageCode: 'de', courseId: 'c1',
      step: 'challenge', vocabIndex: 0, speakStarted: false, speakIndex: 0, practice: null, practiceSummary: null,
      challenge: { started: true, index: 1, answers: {} }, updatedAt: Date.now(),
    })
    let serverDeleted = false
    let deleteBaseVersion: string | null = null
    const { calls: restartCalls } = mockApi({
      ...authRoutes,
      'GET /units/u1/checkpoint': () => ({
        json: { unit_id: 'u1', course_id: 'c1', language_code: 'de', version: serverDeleted ? 3 : 2, updated_at: null, passed: false, checkpoint: null },
      }),
      'DELETE /units/u1/checkpoint': ({ url }) => {
        serverDeleted = true
        deleteBaseVersion = url.searchParams.get('base_version')
        return { json: { unit_id: 'u1', course_id: 'c1', language_code: 'de', version: 3, updated_at: '2026-12-25T10:05:00Z', passed: false, checkpoint: null, applied: true, conflict: false } }
      },
    })
    const restarted = renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson?restart=1', withAuth: true })
    expect(await screen.findByText('Welcome to greetings.')).toBeInTheDocument()
    expect(restartCalls.some((c) => c.method === 'DELETE' && c.path === '/units/u1/checkpoint')).toBe(true)
    expect(deleteBaseVersion).toBe('2')
    restarted.unmount()

    // 2b. Cold direct navigation to ?restart=1 (no local checkpoint or cache) resolves server version via GET before DELETE.
    localStorage.clear()
    let coldDeleted = false
    let coldDeleteBaseVersion: string | null = null
    mockApi({
      ...authRoutes,
      'GET /units/u1/checkpoint': () => ({
        json: {
          unit_id: 'u1', course_id: 'c1', language_code: 'de', version: coldDeleted ? 4 : 3, updated_at: '2026-12-25T10:06:00Z', passed: false,
          checkpoint: coldDeleted ? null : { step: 'vocab', vocab_index: 0, speak_started: false, speak_index: 0, practice: null, practice_summary: null, challenge: null },
        },
      }),
      'DELETE /units/u1/checkpoint': ({ url }) => {
        coldDeleted = true
        coldDeleteBaseVersion = url.searchParams.get('base_version')
        return { json: { unit_id: 'u1', course_id: 'c1', language_code: 'de', version: 4, updated_at: '2026-12-25T10:07:00Z', passed: false, checkpoint: null, applied: true, conflict: false } }
      },
    })
    const coldRestart = renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson?restart=1', withAuth: true })
    expect(await screen.findByText('Welcome to greetings.')).toBeInTheDocument()
    expect(coldDeleteBaseVersion).toBe('3')
    coldRestart.unmount()

    // 3. Offline fallback & conflict resolution: when PUT fails (offline) local progress still resumes; on conflict remote wins cleanly.
    localStorage.clear()
    mockApi({
      ...authRoutes,
      'GET /units/u1/checkpoint': () => ({ json: { unit_id: 'u1', course_id: 'c1', language_code: 'de', version: 0, updated_at: null, passed: false, checkpoint: null } }),
      'PUT /units/u1/checkpoint': () => ({ status: 503, json: { detail: 'offline' } }),
    })
    const offlineRun = renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson', withAuth: true })
    await userEvent.click(await screen.findByRole('button', { name: /continue/i })) // moves to vocab while offline
    expect(screen.getByText('Hallo')).toBeInTheDocument()
    offlineRun.unmount()

    // Reopen when online returns conflict (another device moved further to Challenge 2).
    const { calls: syncCalls } = mockApi({
      ...authRoutes,
      'GET /units/u1/checkpoint': () => ({ json: { unit_id: 'u1', course_id: 'c1', language_code: 'de', version: 0, updated_at: null, passed: false, checkpoint: null } }),
      'PUT /units/u1/checkpoint': () => ({
        json: {
          unit_id: 'u1', course_id: 'c1', language_code: 'de', version: 4, updated_at: '2026-12-25T10:10:00Z', passed: false,
          applied: false, conflict: true,
          checkpoint: {
            step: 'challenge', vocab_index: 0, speak_started: false, speak_index: 0,
            practice: null, practice_summary: null, challenge: { started: true, index: 1, answers: { c1: { option_id: 'c1-a' } } },
          },
        },
      }),
    })
    const conflictResolved = renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson', withAuth: true })
    expect(await screen.findByText('Challenge 2')).toBeInTheDocument()
    expect(syncCalls.some((c) => c.method === 'PUT' && c.path === '/units/u1/checkpoint')).toBe(true)
    conflictResolved.unmount()

    // 4. Offline Restart (stale base_version=2) cannot silently erase newer remote v4 progress upon reconnect.
    localStorage.clear()
    writeLessonCheckpoint({
      version: 1, serverVersion: 2, userId: 'u1', unitId: 'u1', sectionId: 's1', languageCode: 'de', courseId: 'c1',
      step: 'vocab', vocabIndex: 0, speakStarted: false, speakIndex: 0, practice: null, practiceSummary: null,
      challenge: null, updatedAt: Date.now(), pendingReset: true,
    })
    let offlineResetBaseVersion: string | null = null
    const { calls: safeResetCalls } = mockApi({
      ...authRoutes,
      'GET /units/u1/checkpoint': () => ({
        json: {
          unit_id: 'u1', course_id: 'c1', language_code: 'de', version: 4, updated_at: '2026-12-25T10:15:00Z', passed: false,
          checkpoint: {
            step: 'challenge', vocab_index: 0, speak_started: false, speak_index: 0,
            practice: null, practice_summary: null, challenge: { started: true, index: 1, answers: { c1: { option_id: 'c1-a' } } },
          },
        },
      }),
      'DELETE /units/u1/checkpoint': ({ url }) => {
        offlineResetBaseVersion = url.searchParams.get('base_version')
        return {
          json: {
            unit_id: 'u1', course_id: 'c1', language_code: 'de', version: 4, updated_at: '2026-12-25T10:15:00Z', passed: false,
            applied: false, conflict: true,
            checkpoint: {
              step: 'challenge', vocab_index: 0, speak_started: false, speak_index: 0,
              practice: null, practice_summary: null, challenge: { started: true, index: 1, answers: { c1: { option_id: 'c1-a' } } },
            },
          },
        }
      },
    })
    const safeRestart = renderApp(<Tree />, { route: '/app/learn/unit/u1/lesson?restart=1', withAuth: true })
    expect(await screen.findByText('Challenge 2')).toBeInTheDocument()
    expect(safeResetCalls.some((c) => c.method === 'DELETE' && c.path === '/units/u1/checkpoint')).toBe(true)
    expect(offlineResetBaseVersion).toBe('2')
    safeRestart.unmount()
  })
})

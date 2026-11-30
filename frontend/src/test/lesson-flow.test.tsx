import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import LessonPlayer from '../features/learn/LessonPlayer'
import { mockApi, renderApp } from './utils'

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

function routes(extra: Record<string, () => { status?: number; json?: unknown }> = {}, challengeQuestions = [q('c1', 'Challenge question', true)]) {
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
})

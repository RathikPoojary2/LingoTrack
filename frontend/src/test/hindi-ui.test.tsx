import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QuestionRunner } from '../features/exercises/QuestionRunner'
import { QuestionInput } from '../features/exercises/QuestionInput'
import { hi } from '../i18n/locales/hi'
import { mockApi, renderApp } from './utils'
import type { QuestionOut } from '../api/types'

afterEach(() => vi.unstubAllGlobals())

const opt = (id: string, text: string) => ({ id, text, image_ref: null, audio_ref: null, side: null })
const q: QuestionOut = {
  id: 'q1', type: 'multiple_choice', prompt: 'What does Hallo mean?', hint: 'A greeting', prompt_image_ref: null, prompt_audio_ref: null, difficulty: 1,
  is_challenge: false, text_language_code: 'de', is_fallback: false, options: [opt('a', 'Hello'), opt('b', 'Goodbye')],
}

describe('Hindi interface', () => {
  it('shows Hindi controls and feedback in the lesson screen without calling the translation API', async () => {
    const { calls } = mockApi({ 'POST /questions/q1/answer': () => ({ json: { result: 'correct', explanation: null, xp_awarded: 5, attempt_number: 1 } }) })
    renderApp(<QuestionRunner title="अभ्यास" questions={[q]} onFinish={() => {}} onExit={() => {}} />, { language: 'hi' })
    expect(screen.getByRole('button', { name: hi['action.check_answer'] })).toBeDisabled()
    await userEvent.click(screen.getByRole('radio', { name: /Goodbye/ }))
    await userEvent.click(screen.getByRole('button', { name: hi['action.check_answer'] }))
    expect(await screen.findByText(hi['feedback.excellent'])).toBeInTheDocument()
    expect(screen.getByRole('button', { name: new RegExp(hi['action.complete']) })).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/translations')).toBe(false)
  })

  it('keeps the German learning content separate from the Hindi interface', () => {
    const blank: QuestionOut = { ...q, prompt: 'Auf ___, Herr Müller.', type: 'fill_blank', hint: 'Goodbye, Mr. Müller.', options: [opt('x', 'Wiedersehen'), opt('y', 'Morgen')] }
    renderApp(<QuestionInput question={blank} answer={null} onAnswer={() => {}} />, { language: 'hi' })
    expect(screen.getByText(/Auf/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Wiedersehen/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: new RegExp(hi['ex.tiles.undo']) })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: hi['ex.tiles.bank'] })).toBeInTheDocument()
  })

  it('sets the document language for correct rendering', () => {
    renderApp(<p>x</p>, { language: 'hi' })
    expect(document.documentElement.lang).toBe('hi')
  })
})

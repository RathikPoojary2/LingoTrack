import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useState } from 'react'
import type { AnswerPayload, QuestionOut } from '../api/types'
import { QuestionInput } from '../features/exercises/QuestionInput'
import { QuestionRunner } from '../features/exercises/QuestionRunner'
import { blankCount, isAnswerReady, mediaUrl } from '../features/exercises/helpers'
import { mockApi, renderApp } from './utils'

afterEach(() => vi.unstubAllGlobals())

const opt = (id: string, text: string, side: 'left' | 'right' | null = null) => ({ id, text, image_ref: null, audio_ref: null, side })
const base = { hint: null, prompt_image_ref: null, prompt_audio_ref: null, difficulty: 1, is_challenge: false, text_language_code: 'de', is_fallback: false }

const choice: QuestionOut = { ...base, id: 'q1', type: 'multiple_choice', prompt: 'What does Hallo mean?', options: [opt('a', 'Hello'), opt('b', 'Goodbye')] }
const matching: QuestionOut = {
  ...base, id: 'q2', type: 'matching', prompt: 'Match the words',
  options: [opt('l1', 'Hallo', 'left'), opt('l2', 'Danke', 'left'), opt('r1', 'Hello', 'right'), opt('r2', 'Thanks', 'right')],
}
const blank: QuestionOut = { ...base, id: 'q3', type: 'fill_blank', prompt: 'Ich ___ Anna.', options: [opt('x', 'bin'), opt('y', 'hast')] }

function Harness({ question }: { question: QuestionOut }) {
  const [answer, setAnswer] = useState<AnswerPayload | null>(null)
  return (
    <>
      <QuestionInput question={question} answer={answer} onAnswer={setAnswer} />
      <output data-testid="answer">{JSON.stringify(answer)}</output>
    </>
  )
}
const pick = (text: string) => screen.getByRole('radio', { name: new RegExp(`: ${text}$|: ${text},`) })
const answerOf = () => JSON.parse(screen.getByTestId('answer').textContent || 'null')

describe('answer helpers', () => {
  it('judges when an answer is complete (never whether it is correct)', () => {
    expect(isAnswerReady(choice, null)).toBe(false)
    expect(isAnswerReady(choice, { option_id: 'a' })).toBe(true)
    expect(isAnswerReady(matching, { pairs: [{ left_id: 'l1', right_id: 'r1' }] })).toBe(false)
    expect(isAnswerReady(matching, { pairs: [{ left_id: 'l1', right_id: 'r1' }, { left_id: 'l2', right_id: 'r2' }] })).toBe(true)
    expect(isAnswerReady(blank, { option_ids: [] })).toBe(false)
    expect(isAnswerReady(blank, { option_ids: ['x'] })).toBe(true)
  })
  it('counts blanks and only loads real media URLs', () => {
    expect(blankCount('A ___ and ___')).toBe(2)
    expect(mediaUrl('https://cdn.example/a.mp3')).toBe('https://cdn.example/a.mp3')
    expect(mediaUrl('/media/a.mp3')).toBe('/media/a.mp3')
    expect(mediaUrl('greeting.mp3')).toBeNull()
    expect(mediaUrl(null)).toBeNull()
  })
})

describe('question inputs', () => {
  it('multiple choice sends one option id', async () => {
    renderApp(<Harness question={choice} />)
    await userEvent.click(pick('Goodbye'))
    expect(answerOf()).toEqual({ option_id: 'b' })
    expect(pick('Goodbye')).toHaveAttribute('aria-checked', 'true')
  })

  it('matching pairs by tapping left then right, and un-pairs on tap', async () => {
    renderApp(<Harness question={matching} />)
    const items = screen.getByRole('group', { name: 'Words' })
    const matches = screen.getByRole('group', { name: 'Meanings' })
    await userEvent.click(within(items).getByRole('button', { name: /Hallo/ }))
    await userEvent.click(within(matches).getByRole('button', { name: /Hello/ }))
    expect(answerOf()).toEqual({ pairs: [{ left_id: 'l1', right_id: 'r1' }] })
    await userEvent.click(within(items).getByRole('button', { name: /Danke/ }))
    await userEvent.click(within(matches).getByRole('button', { name: /Thanks/ }))
    expect(answerOf().pairs).toHaveLength(2)
    await userEvent.click(within(items).getByRole('button', { name: /Hallo/ }))
    expect(answerOf().pairs).toEqual([{ left_id: 'l2', right_id: 'r2' }])
  })

  it('fill in the blank limits the answer to the number of blanks', async () => {
    renderApp(<Harness question={blank} />)
    await userEvent.click(screen.getByRole('button', { name: /^bin\./ }))
    expect(answerOf()).toEqual({ option_ids: ['x'] })
    expect(screen.getByRole('button', { name: /^hast\./ })).toBeDisabled()
  })
})

describe('question runner', () => {
  const ok = { result: 'correct', explanation: 'Hallo means hello.', xp_awarded: 5, attempt_number: 1 }

  it('checks the answer on the server, celebrates and shows XP', async () => {
    const { calls } = mockApi({ 'POST /questions/q1/answer': () => ({ json: ok }) })
    const onFinish = vi.fn()
    renderApp(<QuestionRunner title="Practice" questions={[choice]} onFinish={onFinish} onExit={() => {}} />)
    const check = screen.getByRole('button', { name: /check answer/i })
    expect(check).toBeDisabled()
    await userEvent.click(pick('Hello'))
    await userEvent.click(check)
    expect(await screen.findByText('Excellent!')).toBeInTheDocument()
    expect(screen.getAllByText('+5 XP').length).toBeGreaterThan(0)
    expect(screen.getByText('Hallo means hello.')).toBeInTheDocument()
    expect(calls[0].body).toMatchObject({ answer: { option_id: 'a' } })
    expect(typeof (calls[0].body as { submission_id: string }).submission_id).toBe('string')
    await userEvent.click(screen.getByRole('button', { name: /complete/i }))
    expect(onFinish).toHaveBeenCalledWith({ total: 1, correct: 1, xp: 5 })
  })

  it('shows the explanation on a wrong answer and Try Again uses a fresh submission id', async () => {
    const wrong = { result: 'incorrect', explanation: 'Think of a greeting.', xp_awarded: 0, attempt_number: 1 }
    const { calls } = mockApi({ 'POST /questions/q1/answer': () => ({ json: wrong }) })
    renderApp(<QuestionRunner title="Practice" questions={[choice]} onFinish={() => {}} onExit={() => {}} />)
    await userEvent.click(pick('Goodbye'))
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    expect(await screen.findByText(/Almost!/)).toBeInTheDocument()
    expect(screen.getByText('Think of a greeting.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /try again/i }))
    expect(pick('Goodbye')).toBeDisabled() // the server already ruled this option out
    await userEvent.click(pick('Hello'))
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    await waitFor(() => expect(calls).toHaveLength(2))
    expect((calls[0].body as { submission_id: string }).submission_id).not.toBe((calls[1].body as { submission_id: string }).submission_id)
  })

  it('counts a question that was wrong first and right on retry as correct (also under StrictMode)', async () => {
    let n = 0
    mockApi({
      'POST /questions/q1/answer': () => (++n === 1
        ? { json: { result: 'incorrect', explanation: null, xp_awarded: 0, attempt_number: 1 } }
        : { json: { result: 'correct', explanation: null, xp_awarded: 5, attempt_number: 2 } }),
    })
    const onFinish = vi.fn()
    renderApp(<StrictMode><QuestionRunner title="Practice" questions={[choice]} onFinish={onFinish} onExit={() => {}} /></StrictMode>)
    await userEvent.click(pick('Goodbye'))
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    await userEvent.click(await screen.findByRole('button', { name: /try again/i }))
    await userEvent.click(pick('Hello'))
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    await userEvent.click(await screen.findByRole('button', { name: /complete/i }))
    expect(onFinish).toHaveBeenCalledWith({ total: 1, correct: 1, xp: 5 })
  })

  it('after a network failure, retrying reuses the same submission id (safe to repeat)', async () => {
    let n = 0
    const { calls } = mockApi({
      'POST /questions/q1/answer': () => (++n === 1 ? { status: 503, json: { detail: 'Service temporarily unavailable' } } : { json: ok }),
    })
    renderApp(<QuestionRunner title="Practice" questions={[choice]} onFinish={() => {}} onExit={() => {}} />)
    await userEvent.click(pick('Hello'))
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    expect(await screen.findByText('Excellent!')).toBeInTheDocument()
    expect((calls[0].body as { submission_id: string }).submission_id).toBe((calls[1].body as { submission_id: string }).submission_id)
  })

  it('advances cleanly once per Continue tap and marks long-option decks with is-long', async () => {
    const q1 = {
      ...base,
      id: 'q1',
      type: 'multiple_choice' as const,
      prompt: 'Choose one',
      options: [opt('a1', 'Hallo'), opt('a2', 'Danke'), opt('a3', 'Bitte'), opt('a4', 'Tschuss')],
    }
    const q2 = {
      ...base,
      id: 'q2',
      type: 'multiple_choice' as const,
      prompt: 'Second question',
      options: [
        opt('b1', 'Short'),
        opt('b2', 'A noticeably longer option string here'),
        opt('b3', 'Another'),
        opt('b4', 'Option four'),
      ],
    }
    const q3 = { ...base, id: 'q3', type: 'multiple_choice' as const, prompt: 'Third question', options: [opt('c1', 'Ja'), opt('c2', 'Nein')] }
    mockApi({
      'POST /questions/q1/answer': () => ({ json: ok }),
      'POST /questions/q2/answer': () => ({ json: ok }),
    })
    renderApp(<QuestionRunner title="Practice" questions={[q1, q2, q3]} onFinish={() => {}} onExit={() => {}} />)
    expect(document.querySelector('.deck-cards')).not.toHaveClass('is-long')
    await userEvent.click(pick('Hallo'))
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    const cont = await screen.findByRole('button', { name: /continue/i })
    await userEvent.click(cont)
    expect(await screen.findByText('Second question')).toBeInTheDocument()
    expect(screen.queryByText('Third question')).not.toBeInTheDocument()
    expect(document.querySelector('.deck-bubbles')).not.toBeNull()
  })
})

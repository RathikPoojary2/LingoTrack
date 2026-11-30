import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SampleLesson, SAMPLE, isSampleCorrect } from '../features/landing/SampleLesson'
import { mockApi, renderApp } from './utils'

afterEach(() => vi.unstubAllGlobals())

const tap = async (word: string) => userEvent.click(screen.getByRole('button', { name: new RegExp(`^${word}\\. Add to your answer`) }))
const ORDER = ['Ich', 'möchte', 'einen', 'Kaffee', 'bitte']

describe('landing sample lesson', () => {
  it('knows the right order', () => {
    expect(isSampleCorrect(SAMPLE.answer)).toBe(true)
    expect(isSampleCorrect([...SAMPLE.answer].reverse())).toBe(false)
    expect(isSampleCorrect(SAMPLE.answer.slice(0, 4))).toBe(false)
  })

  it('rewards a correct sentence with sample XP and never calls the backend', async () => {
    const { calls } = mockApi({})
    renderApp(<SampleLesson />)
    for (const w of ORDER) await tap(w)
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    expect(await screen.findByText(/Excellent!/)).toBeInTheDocument()
    expect(screen.getByText(/not saved/i)).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: /sample xp/i })).toHaveAttribute('aria-valuenow', String(SAMPLE.xp))
    expect(calls).toHaveLength(0)
  })

  it('reacts gently to a wrong order and lets the visitor try again', async () => {
    mockApi({})
    renderApp(<SampleLesson />)
    for (const w of ['möchte', 'Ich', 'einen', 'Kaffee', 'bitte']) await tap(w)
    await userEvent.click(screen.getByRole('button', { name: /check answer/i }))
    expect(await screen.findByText(/Almost!/)).toBeInTheDocument()
    expect(screen.queryByText(/Excellent!/)).not.toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: /sample xp/i })).toHaveAttribute('aria-valuenow', '0')
    // tapping a placed tile takes it back (tap-to-select alternative to dragging)
    const line = screen.getByRole('group', { name: /your german sentence/i })
    await userEvent.click(within(line).getByRole('button', { name: /Word 1: möchte/ }))
    expect(within(line).queryByRole('button', { name: /möchte/ })).not.toBeInTheDocument()
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LandingPage, { ANDROID_BETA_APK_URL } from '../features/landing/LandingPage'
import { SampleLesson, SAMPLE, isSampleCorrect } from '../features/landing/SampleLesson'
import { LanguagePreview } from '../features/landing/LanguagePreview'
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

describe('landing language preview', () => {
  it('shows only the 5 foreign languages in the preview picker', async () => {
    mockApi({
      'GET /languages': () => ({
        json: [
          { code: 'en', name: 'English', native_name: 'English', flag: null, interface_sentence: null, is_interface_language: true, is_learning_language: true },
          { code: 'hi', name: 'Hindi', native_name: 'हिन्दी', flag: null, interface_sentence: null, is_interface_language: true, is_learning_language: true },
          { code: 'de', name: 'German', native_name: 'Deutsch', flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: true },
          { code: 'es', name: 'Spanish', native_name: 'Español', flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: true },
          { code: 'fr', name: 'French', native_name: 'Français', flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: true },
          { code: 'it', name: 'Italian', native_name: 'Italiano', flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: true },
          { code: 'ja', name: 'Japanese', native_name: '日本語', flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: true },
          { code: 'ko', name: 'Korean', native_name: '한국어', flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: true },
          { code: 'ar', name: 'Arabic', native_name: 'العربية', flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: true },
        ],
      }),
    })
    renderApp(<LanguagePreview />)
    const group = await screen.findByRole('radiogroup', { name: 'Pick a language to peek at' })
    const chips = within(group).getAllByRole('radio')
    expect(chips).toHaveLength(5)
    expect(chips.map((c) => c.textContent?.trim())).toEqual(['German', 'Spanish', 'French', 'Italian', 'Japanese'])
  })
})

describe('landing android beta download', () => {
  it('exposes direct APK download link, metadata chips, install steps, and beta notice', () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    mockApi({ 'GET /auth/me': () => ({ status: 401, json: { detail: 'unauthenticated' } }) })
    renderApp(<LandingPage />, { withAuth: true })

    const dl = screen.getByRole('link', { name: /Download for Android/i })
    expect(dl).toHaveAttribute('href', ANDROID_BETA_APK_URL)
    expect(dl).toHaveAttribute('download', 'LingoTrack-v1.0.0-beta.apk')
    expect(ANDROID_BETA_APK_URL).not.toContain('/releases/tag/')

    expect(screen.getByText('Beta v1.0.0')).toBeInTheDocument()
    expect(screen.getByText('14.8 MB')).toBeInTheDocument()
    expect(screen.getByText('Android 7.0+')).toBeInTheDocument()
    expect(screen.getByText(/Install unknown apps/i)).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent(/Beta Testing Notice/i)
  })
})

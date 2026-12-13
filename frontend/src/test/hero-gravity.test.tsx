import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import LandingPage from '../features/landing/LandingPage'
import { mockApi, renderApp } from './utils'

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})

afterEach(() => vi.unstubAllGlobals())

const EXPECTED_GREETINGS = [
  'Hello',
  'नमस्ते',
  'ನಮಸ್ಕಾರ',
  'வணக்கம்',
  'నమస్కారం',
  'നമസ്കാരം',
  'Hallo',
  'Bonjour',
  'Hola',
  'Ciao',
  'こんにちは',
  '안녕하세요',
  '你好',
  'Olá',
  'مرحبًا',
  'Привет',
  'নমস্কার',
  'ਸਤ ਸ੍ਰੀ ਅਕਾਲ',
]

describe('interactive gravity landing hero', () => {
  it('renders the condensed headline, subtitle, CTAs, Lumo, flags, letters and all 18 multilingual greetings initially idle', () => {
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true })
    mockApi({ 'GET /auth/me': () => ({ status: 401, json: { detail: 'unauthenticated' } }) })
    renderApp(<LandingPage />, { withAuth: true })

    const h1 = screen.getByRole('heading', { level: 1 })
    expect(h1).toHaveTextContent(/SAY HELLO/i)
    expect(h1).toHaveTextContent(/TO THE/i)
    expect(h1).toHaveTextContent(/WORLD\./i)
    expect(screen.getByText('One world. Many languages. Endless adventures.')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Start Your Adventure' }).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('link', { name: 'Try a Mini Quest' })).toHaveAttribute('href', '#try')
    expect(screen.getByRole('button', { name: /Say hello to Lumo/i })).toBeInTheDocument()

    for (const word of EXPECTED_GREETINGS) {
      expect(screen.getByText(word)).toBeInTheDocument()
    }
    expect(screen.getByText('Aa')).toBeInTheDocument()
    expect(screen.getByText('अ')).toBeInTheDocument()
    expect(screen.getByText('Grab & toss any word!')).toBeInTheDocument()
    expect(screen.getByText('Speak like a local')).toBeInTheDocument()

    // Gravity starts idle and has no visible gravity button or control panel
    expect(document.querySelector('.hero-gravity')?.classList.contains('is-active')).toBe(false)
    expect(screen.queryByRole('button', { name: /defy gravity/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()

    // Remaining landing sections are preserved
    expect(document.getElementById('languages')).toBeInTheDocument()
    expect(document.getElementById('try')).toBeInTheDocument()
    expect(document.getElementById('map')).toBeInTheDocument()
    expect(document.getElementById('features')).toBeInTheDocument()
  })

  it('adapts non-essential hero objects on compact mobile viewports while preserving core greetings', () => {
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    mockApi({ 'GET /auth/me': () => ({ status: 401, json: { detail: 'unauthenticated' } }) })
    renderApp(<LandingPage />, { withAuth: true })

    expect(screen.getByText('Hello')).toBeInTheDocument()
    expect(screen.getByText('नमस्ते')).toBeInTheDocument()
    expect(screen.getByText('ನಮಸ್ಕಾರ')).toBeInTheDocument()
    expect(screen.getByText('こんにちは')).toBeInTheDocument()
    expect(screen.queryByText('Привет')).not.toBeInTheDocument()
    expect(screen.queryByText('নমস্কার')).not.toBeInTheDocument()
  })
})

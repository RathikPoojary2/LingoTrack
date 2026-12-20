import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { AppRoutes } from '../App'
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
  window.scrollTo = vi.fn()
})

afterEach(() => vi.unstubAllGlobals())

describe('public legal pages and navigation links', () => {
  it('renders Privacy Policy at /privacy-policy without authentication and accurately documents data handling', async () => {
    mockApi({ 'GET /auth/me': () => ({ status: 401, json: { detail: 'Not authenticated' } }) })
    renderApp(<AppRoutes />, { route: '/privacy-policy', withAuth: true })

    expect(await screen.findByRole('heading', { name: /how lingotrack handles your data/i })).toBeInTheDocument()
    const text = document.body.textContent ?? ''
    expect(text).toContain('Google Sign-In')
    expect(text).toContain('Guest & Unauthenticated Visitors')
    expect(text).toContain('Speaking Practice, Audio & Conversation Transcripts')
    expect(text).toContain('Lumo AI')
    expect(text).toContain('Google API Services User Data Policy')
    expect(text).toContain('Limited Use')
    expect(text).toContain('gmail.send')
    expect(text).toContain('lingotrack_session')
    expect(text).toContain('Neon')
    expect(text).toContain('Vercel')
    expect(text).toContain('Render')
    expect(text).toContain('rathikpoojary948@gmail.com')
    expect(text).toMatch(/does not currently provide an automated self-service/i)
    expect(text).not.toMatch(/GOCSPX|refresh_token|jwt_secret|1\/\/0g/i)
  })

  it('renders Terms of Service at /terms-of-service without authentication', async () => {
    mockApi({ 'GET /auth/me': () => ({ status: 401, json: { detail: 'Not authenticated' } }) })
    renderApp(<AppRoutes />, { route: '/terms-of-service', withAuth: true })

    expect(await screen.findByRole('heading', { name: /terms for using lingotrack/i })).toBeInTheDocument()
    const text = document.body.textContent ?? ''
    expect(text).toContain('Acceptance of Terms')
    expect(text).toContain('Eligibility & Account Responsibilities')
    expect(text).toContain('Permitted & Prohibited Usage')
    expect(text).toContain('AI-Generated Content Limitations')
    expect(text).toContain('Language Learning & Translation Accuracy Disclaimers')
    expect(text).toContain('Intellectual Property Rights')
    expect(text).toContain('Third-Party Services')
    expect(text).toContain('Account Suspension & Termination')
    expect(text).toContain('Service Availability & Limitations of Liability')
    expect(text).toContain('India')
    expect(text).toContain('rathikpoojary948@gmail.com')
  })

  it('exposes Privacy Policy and Terms of Service links in the landing footer', async () => {
    mockApi({
      'GET /auth/me': () => ({ status: 401, json: { detail: 'Not authenticated' } }),
      'GET /languages': () => ({ json: { interface_languages: [], learning_languages: [] } }),
    })
    renderApp(<AppRoutes />, { route: '/', withAuth: true })

    const footer = await screen.findByRole('contentinfo')
    expect(footer.querySelector('a[href="/privacy-policy"]')).toBeInTheDocument()
    expect(footer.querySelector('a[href="/terms-of-service"]')).toBeInTheDocument()
  })

  it('exposes Privacy Policy and Terms of Service links on the login page', async () => {
    mockApi({ 'GET /auth/me': () => ({ status: 401, json: { detail: 'Not authenticated' } }) })
    renderApp(<AppRoutes />, { route: '/login', withAuth: true })

    const privacyLink = await screen.findByRole('link', { name: /privacy policy/i })
    const termsLink = screen.getByRole('link', { name: /terms of service/i })
    expect(privacyLink).toHaveAttribute('href', '/privacy-policy')
    expect(termsLink).toHaveAttribute('href', '/terms-of-service')
  })
})

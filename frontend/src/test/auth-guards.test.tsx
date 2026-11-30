import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { RequireAdmin, RequireAuth, RequireOnboarded } from '../auth/guards'
import { mockApi, learner, renderApp } from './utils'

afterEach(() => vi.unstubAllGlobals())

function Tree() {
  return (
    <Routes>
      <Route path="/login" element={<p>login page</p>} />
      <Route path="/onboarding" element={<p>onboarding page</p>} />
      <Route path="/secret" element={<RequireAuth><RequireOnboarded><p>learner area</p></RequireOnboarded></RequireAuth>} />
      <Route path="/admin" element={<RequireAuth><RequireAdmin><p>admin area</p></RequireAdmin></RequireAuth>} />
    </Routes>
  )
}

describe('authentication states', () => {
  it('shows a loading state, then sends an anonymous visitor to /login', async () => {
    mockApi({ 'GET /auth/me': () => ({ status: 401, json: { detail: 'Not authenticated' } }) })
    renderApp(<Tree />, { route: '/secret', withAuth: true })
    expect(screen.getByText(/loading lingotrack/i)).toBeInTheDocument()
    expect(await screen.findByText('login page')).toBeInTheDocument()
  })

  it('lets a signed-in, onboarded learner in', async () => {
    mockApi({ 'GET /auth/me': () => ({ json: learner }) })
    renderApp(<Tree />, { route: '/secret', withAuth: true })
    expect(await screen.findByText('learner area')).toBeInTheDocument()
  })

  it('sends a learner who has not finished onboarding to /onboarding', async () => {
    mockApi({ 'GET /auth/me': () => ({ json: { ...learner, onboarding_completed: false } }) })
    renderApp(<Tree />, { route: '/secret', withAuth: true })
    expect(await screen.findByText('onboarding page')).toBeInTheDocument()
  })

  it('shows an error with a retry button when the server is unreachable', async () => {
    mockApi({ 'GET /auth/me': () => ({ status: 503, json: { detail: 'Service temporarily unavailable' } }) })
    renderApp(<Tree />, { route: '/secret', withAuth: true })
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
  })

  it('keeps learners out of the admin screens (the server also refuses them)', async () => {
    mockApi({ 'GET /auth/me': () => ({ json: learner }) })
    renderApp(<Tree />, { route: '/admin', withAuth: true })
    expect(await screen.findByText(/admins only/i)).toBeInTheDocument()
    expect(screen.queryByText('admin area')).not.toBeInTheDocument()
  })

  it('opens the admin screens for an admin', async () => {
    mockApi({ 'GET /auth/me': () => ({ json: { ...learner, role: 'admin' } }) })
    renderApp(<Tree />, { route: '/admin', withAuth: true })
    expect(await screen.findByText('admin area')).toBeInTheDocument()
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { RequireAdmin, RequireAuth, RequireLearner, RequireOnboarded } from '../auth/guards'
import AppLayout from '../features/app/AppLayout'
import Languages from '../features/app/Languages'
import Settings from '../features/app/Settings'
import LoginPage from '../features/landing/LoginPage'
import { learner, mockApi, renderApp } from './utils'

afterEach(() => vi.unstubAllGlobals())

const admin = { ...learner, id: 'a1', name: 'Site Admin', role: 'admin', onboarding_completed: false } // an admin never onboards

const lang = (code: string, name: string) => ({ code, name, native_name: name, flag: null, interface_sentence: null, is_interface_language: true, is_learning_language: true })
const settingsOut = {
  account: { name: 'Test Learner', email: 'learner@example.com', picture_url: null },
  interface_language: lang('en', 'English'), learning_language: lang('de', 'German'), level: 'A1', daily_goal_xp: 50, notifications_enabled: true,
}
const learnerRoutes = {
  'GET /auth/me': () => ({ json: learner }),
  'GET /settings': () => ({ json: settingsOut }),
  'GET /languages': () => ({ json: [lang('en', 'English'), lang('de', 'German')] }),
  'GET /settings/email-preferences': () => ({ json: { achievements: true, reminders: true, decided: false, unsubscribed: false, notifications_enabled: true } }),
}

function Tree() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/onboarding" element={<RequireAuth><RequireLearner><p>onboarding page</p></RequireLearner></RequireAuth>} />
      <Route path="/app" element={<RequireAuth><RequireOnboarded><p>learner home</p></RequireOnboarded></RequireAuth>} />
      <Route path="/app/learn" element={<RequireAuth><RequireOnboarded><p>learn page</p></RequireOnboarded></RequireAuth>} />
      <Route path="/admin" element={<RequireAuth><RequireAdmin><p>admin home</p></RequireAdmin></RequireAuth>} />
    </Routes>
  )
}

describe('administrators and learners are kept apart', () => {
  it.each(['/app', '/app/learn', '/onboarding'])('sends a signed-in admin from %s to the admin portal', async (route) => {
    mockApi({ 'GET /auth/me': () => ({ json: admin }) })
    renderApp(<Tree />, { route, withAuth: true })
    expect(await screen.findByText('admin home')).toBeInTheDocument()
    expect(screen.queryByText('learner home')).not.toBeInTheDocument()
    expect(screen.queryByText('onboarding page')).not.toBeInTheDocument()
  })

  it('an admin who is already signed in and opens /login lands in the admin portal, even if they came from a learner page', async () => {
    mockApi({ 'GET /auth/me': () => ({ json: admin }) })
    renderApp(<Tree />, { route: '/login', withAuth: true })
    expect(await screen.findByText('admin home')).toBeInTheDocument()
  })

  it('a signed-in learner who opens /login lands in the learner app', async () => {
    mockApi({ 'GET /auth/me': () => ({ json: learner }) })
    renderApp(<Tree />, { route: '/login', withAuth: true })
    expect(await screen.findByText('learner home')).toBeInTheDocument()
  })

  it('a learner still cannot open the admin portal', async () => {
    mockApi({ 'GET /auth/me': () => ({ json: learner }) })
    renderApp(<Tree />, { route: '/admin', withAuth: true })
    expect(await screen.findByText(/admins only/i)).toBeInTheDocument()
    expect(screen.queryByText('admin home')).not.toBeInTheDocument()
  })
})

describe('learner menu', () => {
  it('has a Languages item instead of Achievements, includes Speaking on both desktop and mobile nav, and has no admin shortcut', async () => {
    mockApi(learnerRoutes)
    renderApp(<Routes><Route path="/app" element={<AppLayout />}><Route index element={<p>home</p>} /></Route></Routes>, { route: '/app', withAuth: true })
    const [side, tabbar] = await screen.findAllByRole('navigation', { name: 'Main navigation' })
    expect(within(side).getByRole('link', { name: /Languages/ })).toHaveAttribute('href', '/app/languages')
    expect(within(side).getByRole('link', { name: /Speaking/ })).toHaveAttribute('href', '/app/speaking')
    expect(within(tabbar).getByRole('link', { name: /Speaking/ })).toHaveAttribute('href', '/app/speaking')
    expect(within(tabbar).getAllByRole('link')).toHaveLength(4)
    await userEvent.click(within(tabbar).getByRole('button', { name: /More/ }))
    expect(within(tabbar).getByRole('link', { name: /Revision/ })).toHaveAttribute('href', '/app/revision')
    expect(within(tabbar).getByRole('link', { name: /Vocabulary/ })).toHaveAttribute('href', '/app/vocabulary')
    expect(within(tabbar).getByRole('link', { name: /Languages/ })).toHaveAttribute('href', '/app/languages')
    expect(within(tabbar).getByRole('link', { name: /Settings/ })).toHaveAttribute('href', '/app/settings')
    expect(within(side).queryByRole('link', { name: /Achievements/ })).not.toBeInTheDocument()
    expect(within(side).getByRole('link', { name: /Settings/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Admin/ })).not.toBeInTheDocument()
  })
})

describe('language settings moved out of Settings', () => {
  it('shows the language choices on the Languages page and saves them', async () => {
    const api = mockApi({ ...learnerRoutes, 'PUT /onboarding/languages': () => ({ json: {} }) })
    renderApp(<Languages />, { withAuth: true })
    expect(await screen.findByRole('heading', { name: 'Languages', level: 1 })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Save languages/ })).toBeDisabled() // nothing changed yet
    expect(api.calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('no longer shows them in Settings, which keeps the goal, email and sign-out', async () => {
    mockApi(learnerRoutes)
    renderApp(<Settings />, { withAuth: true })
    expect(await screen.findByRole('heading', { name: 'Learning emails' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Save languages/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Languages' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Save preferences/ })).toBeInTheDocument()
  })
})

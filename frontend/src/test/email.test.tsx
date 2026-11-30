import { describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router-dom'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminEmailDelivery, AdminEmailOverview, EmailPreferences as Prefs } from '../api/types'
import AdminEmail from '../features/admin/AdminEmail'
import EmailPreferences from '../features/app/EmailPreferences'
import UnsubscribePage from '../features/landing/UnsubscribePage'
import Onboarding from '../features/onboarding/Onboarding'
import { learner, mockApi, renderApp } from './utils'

// Learning emails are on by default: a learner who has never chosen receives them.
const none: Prefs = { achievements: true, reminders: true, decided: false, unsubscribed: false, notifications_enabled: true }
const on: Prefs = { ...none, decided: true }

describe('Email preferences (Settings)', () => {
  it('starts switched on, and saves a choice immediately', async () => {
    const api = mockApi({
      'GET /settings/email-preferences': () => ({ json: none }),
      'PUT /settings/email-preferences': ({ body }) => ({ json: { ...none, decided: true, ...(body as object) } }),
    })
    renderApp(<EmailPreferences />)
    const box = await screen.findByRole('checkbox', { name: /Achievements, streaks/ })
    expect(box).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Practice reminders/ })).toBeChecked()
    expect(api.calls.filter((c) => c.method === 'PUT')).toHaveLength(0) // nothing is saved just by looking
    await userEvent.click(box)
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT' && JSON.stringify(c.body) === '{"achievements":false}')).toBe(true))
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /Achievements, streaks/ })).not.toBeChecked())
  })

  it('shows an opted-in learner their choices and lets them switch one off', async () => {
    const api = mockApi({
      'GET /settings/email-preferences': () => ({ json: on }),
      'PUT /settings/email-preferences': ({ body }) => ({ json: { ...on, ...(body as object) } }),
    })
    renderApp(<EmailPreferences />)
    const box = await screen.findByRole('checkbox', { name: /Practice reminders/ })
    expect(box).toBeChecked()
    await userEvent.click(box)
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT' && JSON.stringify(c.body) === '{"reminders":false}')).toBe(true))
  })

  it('offers to turn learning emails back on after an unsubscribe', async () => {
    const api = mockApi({
      'GET /settings/email-preferences': () => ({ json: { ...on, unsubscribed: true } }),
      'PUT /settings/email-preferences': () => ({ json: on }),
    })
    renderApp(<EmailPreferences />)
    expect(await screen.findByText(/You have unsubscribed/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Turn learning emails back on' }))
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT' && (c.body as { reminders: boolean }).reminders === true)).toBe(true))
    await waitFor(() => expect(screen.queryByText(/You have unsubscribed/)).not.toBeInTheDocument())
  })

  it('explains when the master reminders switch is off', async () => {
    mockApi({ 'GET /settings/email-preferences': () => ({ json: { ...on, notifications_enabled: false } }) })
    renderApp(<EmailPreferences />)
    expect(await screen.findByText(/reminders switch above is off/)).toBeInTheDocument()
  })

  it('shows an error with retry when preferences cannot load, and a message when saving fails', async () => {
    let calls = 0
    mockApi({
      'GET /settings/email-preferences': () => (++calls === 1 ? { status: 500, json: { detail: 'x' } } : { json: none }),
      'PUT /settings/email-preferences': () => ({ status: 422, json: { detail: 'Not allowed' } }),
    })
    renderApp(<EmailPreferences />)
    await userEvent.click(await screen.findByRole('button', { name: /try again/i }))
    await userEvent.click(await screen.findByRole('checkbox', { name: /Practice reminders/ }))
    expect(await screen.findByText('Not allowed')).toBeInTheDocument()
  })
})

describe('Onboarding and email', () => {
  const languages = [
    { code: 'en', name: 'English', native_name: 'English', flag: null, interface_sentence: 'I speak English', is_interface_language: true, is_learning_language: false },
    { code: 'de', name: 'German', native_name: 'Deutsch', flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: true },
  ]
  const routes = () => ({
    'GET /auth/me': () => ({ json: { ...learner, onboarding_completed: false } }),
    'GET /languages': () => ({ json: languages }),
    'GET /onboarding': () => ({ json: { onboarding_completed: false, settings: null, recommended_level: 'A1' } }),
    'POST /onboarding': () => ({ status: 201, json: {} }),
    'PUT /settings/email-preferences': () => ({ json: on }),
  })
  const walk = async () => {
    await userEvent.click(await screen.findByRole('radio', { name: /English/ }))
    await userEvent.click(screen.getByRole('button', { name: /continue/i }))
    await userEvent.click(await screen.findByRole('radio', { name: /German/ }))
    await userEvent.click(screen.getByRole('button', { name: /continue/i }))
  }
  const view = () => renderApp(<Routes><Route path="/onboarding" element={<Onboarding />} /></Routes>, { route: '/onboarding', withAuth: true })

  it('asks nothing about email and saves no email preference', async () => {
    const api = mockApi(routes())
    view()
    await walk()
    expect(screen.queryByRole('checkbox', { name: /Email me about my progress/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /start/i }))
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.path === '/onboarding')).toBe(true))
    expect(api.calls.some((c) => c.path === '/settings/email-preferences')).toBe(false)
  })
})

describe('Unsubscribe page', () => {
  const view = (route: string) => renderApp(<Routes><Route path="/unsubscribe" element={<UnsubscribePage />} /></Routes>, { route })

  it('does nothing until the button is pressed, then confirms', async () => {
    const api = mockApi({ 'POST /email/unsubscribe': () => ({ json: { unsubscribed: true } }) })
    view('/unsubscribe?t=signed-token-value')
    expect(api.calls).toHaveLength(0) // opening the link (or a mail scanner prefetching it) changes nothing
    await userEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }))
    expect(await screen.findByRole('heading', { name: 'You are unsubscribed' })).toBeInTheDocument()
    expect(api.calls).toEqual([{ method: 'POST', path: '/email/unsubscribe', body: { token: 'signed-token-value' } }])
  })

  it('shows a clear error for an invalid link and for a missing token', async () => {
    mockApi({ 'POST /email/unsubscribe': () => ({ status: 400, json: { detail: 'This unsubscribe link is not valid.' } }) })
    view('/unsubscribe?t=bad-token-value')
    await userEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }))
    expect(await screen.findByText(/not valid or is incomplete/)).toBeInTheDocument()
  })

  it('disables the button when there is no token', () => {
    mockApi({})
    view('/unsubscribe')
    expect(screen.getByRole('button', { name: 'Unsubscribe' })).toBeDisabled()
    expect(screen.getByText(/needs the link from your email/)).toBeInTheDocument()
  })
})

describe('Admin email operations', () => {
  const delivery = (over: Partial<AdminEmailDelivery>): AdminEmailDelivery => ({
    id: 'd1', event_type: 'user.registered', template: 'welcome', category: 'transactional', user_id: '12345678-aaaa', recipient: 'a***@example.com',
    status: 'accepted', attempts: 1, subject: 'Welcome', last_error: null, provider_message_id: 'msg_1', created_at: '2026-10-16T10:00:00Z',
    updated_at: '2026-10-16T10:00:00Z', accepted_at: '2026-10-16T10:00:01Z', delivered_at: null, next_attempt_at: null, ...over,
  })
  const overview = (over: Partial<AdminEmailOverview> = {}): AdminEmailOverview => ({
    provider: { name: 'resend', configured: true, sender: 'LingoTrack <hello@mail.test>', webhook_secret_set: false, confirms_delivery: true, app_base_url: 'https://app.test' },
    totals: { accepted: 2, failed: 1 }, total: 3, suppressed_addresses: 1,
    templates: [{ name: 'welcome', event_type: 'user.registered', category: 'transactional', active: true },
      { name: 'inactivity_reminder', event_type: 'learning.inactive', category: 'reminder', active: false }],
    recent: [], ...over,
  })

  it('shows real totals, provider state, templates and sends, never a secret', async () => {
    mockApi({
      'GET /admin/email/overview': () => ({ json: overview() }),
      'GET /admin/email/deliveries': () => ({ json: { total: 2, items: [delivery({}), delivery({ id: 'd2', status: 'failed', provider_message_id: null, last_error: 'the provider rejected the email (HTTP 422)' })] } }),
    })
    const { container } = renderApp(<AdminEmail />)
    expect(await screen.findByText('Total recorded')).toBeInTheDocument()
    expect(screen.getByText('Suppressed addresses')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Provider' })).not.toBeInTheDocument()
    expect(screen.getByText('switched off')).toBeInTheDocument()
    expect(await screen.findByText(/HTTP 422/)).toBeInTheDocument()
    expect(screen.getAllByText(/a\*\*\*@example\.com/).length).toBeGreaterThan(0)
    expect(container.textContent).not.toMatch(/re_|whsec_/)
    // "accepted" is shown as accepted, never as delivered
    expect(screen.getAllByText('accepted').length).toBeGreaterThan(0)
    expect(screen.queryAllByText('delivered', { selector: '.ap-state' })).toHaveLength(0)
  })

  it('does not render the Provider section for SMTP and never exposes credentials', async () => {
    mockApi({
      'GET /admin/email/overview': () => ({ json: overview({ provider: { name: 'smtp', configured: true, sender: 'LingoTrack <me@gmail.com>', webhook_secret_set: false, confirms_delivery: false, app_base_url: 'https://app.test' } }) }),
      'GET /admin/email/deliveries': () => ({ json: { total: 0, items: [] } }),
    })
    const { container } = renderApp(<AdminEmail />)
    expect(await screen.findByText('Total recorded')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Provider' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Webhook signing secret/)).not.toBeInTheDocument()
    expect(container.textContent).not.toMatch(/password|app password/i)
  })

  it('warns when email is switched off and shows an empty state with no sends', async () => {
    mockApi({
      'GET /admin/email/overview': () => ({ json: overview({ provider: { name: 'disabled', configured: false, sender: null, webhook_secret_set: false, confirms_delivery: false, app_base_url: 'http://localhost:5173' }, totals: {}, total: 0 }) }),
      'GET /admin/email/deliveries': () => ({ json: { total: 0, items: [] } }),
    })
    renderApp(<AdminEmail />)
    expect(await screen.findByText(/Email delivery is switched off/)).toBeInTheDocument()
    expect(await screen.findByText('No sends recorded')).toBeInTheDocument()
  })

  it('only offers Retry for failed sends the provider never accepted, and re-queues on click', async () => {
    const api = mockApi({
      'GET /admin/email/overview': () => ({ json: overview() }),
      'GET /admin/email/deliveries': () => ({ json: { total: 2, items: [delivery({}), delivery({ id: 'd2', status: 'failed', provider_message_id: null })] } }),
      'POST /admin/email/deliveries/d2/retry': () => ({ json: delivery({ id: 'd2', status: 'queued', provider_message_id: null }) }),
    })
    renderApp(<AdminEmail />)
    const retry = await screen.findAllByRole('button', { name: /Retry/ })
    expect(retry).toHaveLength(1)
    await userEvent.click(retry[0])
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.path === '/admin/email/deliveries/d2/retry')).toBe(true))
  })

  it('shows the server refusal when a retry would duplicate a send', async () => {
    mockApi({
      'GET /admin/email/overview': () => ({ json: overview() }),
      'GET /admin/email/deliveries': () => ({ json: { total: 1, items: [delivery({ status: 'failed', provider_message_id: null })] } }),
      'POST /admin/email/deliveries/d1/retry': () => ({ status: 409, json: { detail: 'Only a failed send that the provider never accepted can be retried.' } }),
    })
    renderApp(<AdminEmail />)
    await userEvent.click(await screen.findByRole('button', { name: /Retry/ }))
    expect(await screen.findByText(/never accepted can be retried/)).toBeInTheDocument()
  })

  it('previews a template inside a sandboxed frame, labelled as sample data', async () => {
    mockApi({
      'GET /admin/email/overview': () => ({ json: overview() }),
      'GET /admin/email/deliveries': () => ({ json: { total: 0, items: [] } }),
      'GET /admin/email/templates/welcome/preview': () => ({ json: { template: 'welcome', sample: true, subject: 'Welcome to LingoTrack, Sample!', html: '<p>SAMPLE DATA</p>', text: 'SAMPLE DATA: plain' } }),
    })
    renderApp(<AdminEmail />)
    await userEvent.click(await screen.findByRole('button', { name: /Preview welcome/ }))
    const frame = await screen.findByTitle('welcome email preview')
    expect(frame).toHaveAttribute('sandbox', '')
    expect(frame).toHaveAttribute('srcdoc', expect.stringContaining('SAMPLE DATA'))
    expect(screen.getByText('sample data')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Plain text' }))
    expect(screen.getByText(/SAMPLE DATA: plain/)).toBeInTheDocument()
  })

  it('shows an error with retry when the overview cannot load', async () => {
    mockApi({ 'GET /admin/email/overview': () => ({ status: 403, json: { detail: 'Admin access required' } }) })
    renderApp(<AdminEmail />)
    expect(await screen.findByText('Admin access required')).toBeInTheDocument()
  })
})

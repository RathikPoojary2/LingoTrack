import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Languages from '../features/app/Languages'
import { learner, mockApi, renderApp } from './utils'

afterEach(() => vi.unstubAllGlobals())

// A slice of the real catalogue as GET /languages returns it. Only these languages may ever appear on the page.
const lang = (code: string, name: string, native: string, extra: Record<string, unknown> = {}) => ({
  code, name, native_name: native, flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: true,
  locale: null, text_direction: 'ltr', learning_status: 'available', speaking_status: 'documented', ...extra,
})
const CATALOGUE = [
  lang('en', 'English', 'English', { is_interface_language: true }),
  lang('hi', 'Hindi', 'हिंदी', { is_interface_language: true }),
  lang('de', 'German', 'Deutsch'),
  lang('kn', 'Kannada', 'ಕನ್ನಡ'),
  lang('ur', 'Urdu', 'اردو', { text_direction: 'rtl', locale: 'ur-IN' }),
  lang('sa', 'Sanskrit', 'संस्कृतम्', { speaking_status: 'unsupported' }),
  lang('ml', 'Malayalam', 'മലയാളം', { is_learning_language: false, learning_status: 'coming_soon' }),
]
const brief = (code: string, name: string) => ({ code, name, native_name: name })
const settingsOut = {
  account: { name: 'Test Learner', email: 'learner@example.com', picture_url: null },
  interface_language: brief('en', 'English'), learning_language: brief('de', 'German'), level: 'A1', daily_goal_xp: 50, notifications_enabled: true,
}
const routes = (extra: Record<string, () => { status?: number; json?: unknown }> = {}) => ({
  'GET /auth/me': () => ({ json: learner }),
  'GET /settings': () => ({ json: settingsOut }),
  'GET /languages': () => ({ json: CATALOGUE }),
  ...extra,
})

async function open(extra = {}) {
  const api = mockApi(routes(extra))
  renderApp(<Languages />, { withAuth: true })
  const grid = await screen.findByRole('radiogroup', { name: 'Learning language' })
  await within(grid).findAllByRole('radio') // the cards arrive once GET /languages has answered
  return { api, grid, iface: screen.getByRole('radiogroup', { name: 'Interface language' }) }
}

describe('Languages gallery', () => {
  it('shows exactly the languages the API returns, with lessons and voice honestly marked', async () => {
    const { grid, iface } = await open()
    const names = within(grid).getAllByRole('radio').map((r) => r.textContent ?? '')
    expect(names).toHaveLength(CATALOGUE.length) // every catalogue language is a destination, nothing else is invented
    expect(within(iface).getAllByRole('radio')).toHaveLength(2) // only the interface languages
    expect(within(grid).queryByRole('radio', { name: /Korean/ })).not.toBeInTheDocument() // not in the API response, so not on the page
    const malayalam = within(grid).getByRole('radio', { name: /Malayalam/ })
    expect(malayalam).toBeDisabled()
    expect(malayalam).toHaveTextContent('Coming soon')
    expect(within(grid).getByRole('radio', { name: /Kannada/ })).toHaveTextContent('Lessons ready')
    expect(within(grid).getByRole('radio', { name: /Sanskrit/ })).toHaveTextContent('No voice chat')
    expect(within(grid).getByRole('radio', { name: /Kannada/ })).toHaveTextContent('Voice chat')
  })

  it('searches live by name or native script', async () => {
    const { grid } = await open()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search languages' }), 'kan')
    expect(within(grid).getAllByRole('radio')).toHaveLength(1)
    expect(within(grid).getByRole('radio', { name: /Kannada/ })).toBeInTheDocument()
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search languages' }))
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search languages' }), 'اردو')
    expect(within(grid).getByRole('radio', { name: /Urdu/ })).toBeInTheDocument()
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search languages' }))
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search languages' }), 'zzzz')
    expect(screen.getByText('No language matches your search')).toBeInTheDocument()
  })

  it('filters All / Indian / International / Lessons ready', async () => {
    const { grid } = await open()
    await userEvent.click(screen.getByRole('button', { name: 'Indian' }))
    const indian = within(grid).getAllByRole('radio').map((r) => r.textContent ?? '')
    expect(indian.some((n) => /Kannada/.test(n)) && indian.some((n) => /Hindi/.test(n)) && indian.some((n) => /Urdu/.test(n))).toBe(true)
    expect(indian.some((n) => /German|English/.test(n))).toBe(false)
    await userEvent.click(screen.getByRole('button', { name: 'International' }))
    expect(within(grid).getByRole('radio', { name: /German/ })).toBeInTheDocument()
    expect(within(grid).queryByRole('radio', { name: /Kannada/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Lessons ready' }))
    expect(within(grid).queryByRole('radio', { name: /Malayalam/ })).not.toBeInTheDocument() // no lessons yet
    await userEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(within(grid).getAllByRole('radio')).toHaveLength(CATALOGUE.length)
  })

  it('opens a larger preview for the chosen language and only claims what is supported', async () => {
    const { grid } = await open()
    const save = screen.getByRole('button', { name: /Save languages/ })
    expect(save).toBeDisabled() // nothing changed yet
    await userEvent.click(within(grid).getByRole('radio', { name: /Kannada/ }))
    expect(save).toBeEnabled()
    const preview = await screen.findByRole('region', { name: 'Kannada' })
    expect(within(preview).getByText('Beginner (A1) course: ready to start.')).toBeInTheDocument()
    expect(within(preview).getByText(/Google lists this language/)).toBeInTheDocument()
    expect(within(preview).getByText(/Kannada uses the Kannada writing system/)).toBeInTheDocument()
    expect(within(preview).getByText(/Recommended path/)).toBeInTheDocument()
    await userEvent.click(within(grid).getByRole('radio', { name: /Sanskrit/ }))
    const sanskrit = await screen.findByRole('region', { name: 'Sanskrit' })
    expect(within(sanskrit).getByText('Voice chat: not available for this language.')).toBeInTheDocument()
    expect(within(sanskrit).queryByText(/Google lists this language/)).not.toBeInTheDocument()
  })

  it('never lets the same language be both the interface and the learning language', async () => {
    const { grid, iface } = await open()
    expect(within(grid).getByRole('radio', { name: /English/ })).toBeDisabled() // English is the interface language
    expect(within(iface).getByRole('radio', { name: /German|Hindi/ })).toBeEnabled()
    await userEvent.click(within(iface).getByRole('radio', { name: /Hindi/ }))
    expect(within(grid).getByRole('radio', { name: /Hindi/ })).toBeDisabled()
    expect(within(grid).getByRole('radio', { name: /English/ })).toBeEnabled()
    await userEvent.click(within(grid).getByRole('radio', { name: /Kannada/ }))
    expect(within(iface).queryByRole('radio', { name: /Kannada/ })).not.toBeInTheDocument() // Kannada is not an interface language here
  })

  it('moves the language you speak to the end of the learning gallery', async () => {
    const { grid, iface } = await open()
    const order = () => within(grid).getAllByRole('radio').map((r) => /English|Hindi|German|Kannada|Urdu|Sanskrit|Malayalam/.exec(r.textContent ?? '')?.[0])
    expect(order().at(-1)).toBe('English') // English is spoken, so it sits last and is disabled
    expect(order().slice(0, 2)).toEqual(['Hindi', 'German']) // the rest keep the catalogue order
    await userEvent.click(within(iface).getByRole('radio', { name: /Hindi/ }))
    expect(order().at(-1)).toBe('Hindi') // now Hindi is the spoken language, so it moves down
    expect(order()[0]).toBe('English') // and English returns to its normal place, usable again
    expect(within(grid).getByRole('radio', { name: /English/ })).toBeEnabled()
    expect(within(grid).getAllByRole('radio')).toHaveLength(CATALOGUE.length) // nothing is removed, only reordered
  })

  it('does not let a language without lessons be chosen', async () => {
    const { grid } = await open()
    await userEvent.click(within(grid).getByRole('radio', { name: /Malayalam/ }))
    expect(screen.getByRole('button', { name: /Save languages/ })).toBeDisabled()
  })

  it('shows right-to-left names in their own direction', async () => {
    const { grid } = await open()
    const native = within(within(grid).getByRole('radio', { name: /Urdu/ })).getByText('اردو')
    expect(native).toHaveAttribute('dir', 'rtl')
    expect(native).toHaveAttribute('lang', 'ur-IN')
  })

  it('saves through the existing endpoint with exactly the two language codes and no level', async () => {
    const { api, grid } = await open({ 'PUT /onboarding/languages': () => ({ json: {} }) })
    await userEvent.click(within(grid).getByRole('radio', { name: /Kannada/ }))
    await userEvent.click(screen.getByRole('button', { name: /Save languages/ }))
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT')).toBe(true))
    const put = api.calls.filter((c) => c.method === 'PUT')
    expect(put).toHaveLength(1)
    expect(put[0].path).toBe('/onboarding/languages')
    expect(put[0].body).toEqual({ interface_language: 'en', learning_language: 'kn' }) // no level, no progress reset, nothing else
    expect(api.calls.some((c) => c.method === 'DELETE' || (c.method === 'POST' && /progress|reset/.test(c.path)))).toBe(false)
  })

  it('shows the server message when the backend refuses a choice', async () => {
    const { grid } = await open({ 'PUT /onboarding/languages': () => ({ status: 422, json: { detail: 'The learning language must be different from the interface language' } }) })
    await userEvent.click(within(grid).getByRole('radio', { name: /Kannada/ }))
    await userEvent.click(screen.getByRole('button', { name: /Save languages/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('must be different')
  })
})

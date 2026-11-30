import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import AdminLayout from '../features/admin/AdminLayout'
import AdminLanguages from '../features/admin/AdminLanguages'
import AdminOverview from '../features/admin/AdminOverview'
import AdminUsers from '../features/admin/AdminUsers'
import { COUNTRY_NAME, LANGUAGE_GEO, LanguageTag } from '../features/admin/flags'
import { learner, mockApi, renderApp } from './utils'

const me = { 'GET /auth/me': () => ({ json: { ...learner, role: 'admin', name: 'Ada Admin' } }) }

afterEach(() => vi.unstubAllGlobals())

const lang = (code: string, name: string, over: Record<string, unknown> = {}) => ({
  code, name, native_name: name, flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: true, is_active: true,
  sort_order: 1, interface_users: 0, learning_users: 0, ...over,
})
const unit = (id: string, published: boolean, qt: number, qp: number) => ({ id, title: id, slug: id, is_published: published, questions_total: qt, questions_published: qp, vocabulary_count: 8, sentences_count: 4, pass_threshold_percent: 70 })
const course = (id: string, code: string, published: boolean) => ({ id, slug: `${code}-a1`, language_code: code, level: 'A1', title: `${code} course`, description: null, is_published: published, sections_count: 1, units_count: 2, created_at: '', updated_at: '' })
const tree = (c: ReturnType<typeof course>, units: ReturnType<typeof unit>[]) => ({ ...c, sections: [{ id: `s-${c.id}`, title: 'Foundation', is_published: true, units }] })

describe('flags and language metadata', () => {
  it('has explicit metadata for every supported language and never ties a language to a single country when several apply', () => {
    for (const code of ['en', 'de', 'es', 'fr', 'it', 'ja', 'hi', 'kn', 'ta', 'te']) {
      expect(LANGUAGE_GEO[code], code).toBeDefined()
      expect(COUNTRY_NAME[LANGUAGE_GEO[code].primary]).toBeTruthy()
    }
    expect(LANGUAGE_GEO.es.also).toEqual(expect.arrayContaining(['MX', 'AR']))
    expect(LANGUAGE_GEO.en.also).toEqual(expect.arrayContaining(['US']))
    expect(LANGUAGE_GEO.fr.also).toContain('CA')
  })

  it('prints the language name next to decorative flags and lists the countries in a tooltip', () => {
    const { container } = render(<LanguageTag code="es" name="Spanish" all />)
    expect(screen.getByText('Spanish')).toBeInTheDocument()
    const tag = container.querySelector('.lang-tag')!
    expect(tag).toHaveAttribute('title', expect.stringContaining('Mexico'))
    expect(container.querySelectorAll('svg.flag').length).toBe(3)
    container.querySelectorAll('svg.flag').forEach((f) => expect(f).toHaveAttribute('aria-hidden', 'true'))
  })

  it('shows one flag by default and survives an unknown language code', () => {
    const { container } = render(<><LanguageTag code="fr" name="French" /><LanguageTag code="xx" name="Klingon" /></>)
    expect(container.querySelectorAll('svg.flag').length).toBe(1)
    expect(screen.getByText('Klingon')).toBeInTheDocument()
  })
})

describe('Admin Portal shell', () => {
  it('has its own navigation with the required sections and nested content group, separate from the learner app', () => {
    mockApi({ ...me })
    renderApp(
      <Routes><Route path="/admin" element={<AdminLayout />}><Route index element={<p>child</p>} /></Route></Routes>,
      { route: '/admin', withAuth: true },
    )
    const nav = screen.getByRole('navigation', { name: 'Admin' })
    for (const name of ['Dashboard', 'Users', 'Languages', 'Courses', 'Units', 'Questions', 'Vocabulary', 'Analytics', 'Platform Activity', 'Settings']) {
      expect(within(nav).getByRole('link', { name })).toBeInTheDocument()
    }
    expect(within(nav).getByRole('link', { name: 'Units' })).toHaveAttribute('href', '/admin/content/units')
    expect(screen.getByText('Admin Portal')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Learner app/ })).not.toBeInTheDocument() // no door into learner content
    expect(document.querySelector('a[href^="/app"]')).toBeNull()
  })
})

describe('Languages management', () => {
  const routes = () => ({
    'GET /admin/languages': () => ({
      json: [
        lang('en', 'English', { is_interface_language: true }), lang('hi', 'Hindi', { is_interface_language: true, is_learning_language: false }),
        lang('de', 'German'), lang('es', 'Spanish'), lang('fr', 'French'), lang('ja', 'Japanese'),
      ],
    }),
    'GET /admin/courses': () => ({ json: [course('c-de', 'de', true), course('c-es', 'es', true), course('c-ja', 'ja', false), course('c-en', 'en', true)] }),
    'GET /admin/courses/c-de': () => ({ json: tree(course('c-de', 'de', true), [unit('u1', true, 10, 10), unit('u2', true, 10, 10)]) }),
    'GET /admin/courses/c-es': () => ({ json: tree(course('c-es', 'es', true), [unit('u3', true, 10, 10), unit('u4', false, 10, 0)]) }),
    'GET /admin/courses/c-ja': () => ({ json: tree(course('c-ja', 'ja', false), [unit('u5', false, 10, 0)]) }),
    'GET /admin/courses/c-en': () => ({ json: tree(course('c-en', 'en', true), [unit('u6', true, 5, 5)]) }),
  })

  it('shows, from real course data, which learning languages are complete, partial, draft or missing, and separates interface-only languages', async () => {
    mockApi({ ...routes() })
    renderApp(<AdminLanguages />)
    await screen.findAllByText('Fully published', { selector: '.ap-state' })
    const card = (name: string) => screen.getByText(name, { selector: '.lang-tag span:last-child' }).closest('.ap-lang-card') as HTMLElement
    expect(within(card('German')).getByText('Fully published')).toBeInTheDocument()
    expect(within(card('Spanish')).getByText('Partly published')).toBeInTheDocument()
    expect(within(card('Spanish')).getByText(/1\/2 published/)).toBeInTheDocument()
    expect(within(card('Japanese')).getByText('Course in draft')).toBeInTheDocument()
    expect(within(card('French')).getByText('No course yet')).toBeInTheDocument()
    expect(within(card('French')).getByText(/No course exists for this language yet/)).toBeInTheDocument()
    expect(within(card('Hindi')).getByText('Interface only')).toBeInTheDocument()
    expect(screen.getByText('Missing or draft content').closest('.ap-stat')).toHaveTextContent('French, Japanese')
  })

  it('filters to the languages that still need content and keeps the existing toggle operations', async () => {
    const user = userEvent.setup()
    const { calls } = mockApi({ ...routes(), 'PATCH /admin/languages/de': () => ({ json: lang('de', 'German') }) })
    renderApp(<AdminLanguages />)
    await screen.findByText('Partly published', { selector: '.ap-state' })
    await user.click(screen.getByRole('button', { name: 'Needs content' }))
    expect(screen.queryByText('German', { selector: '.lang-tag span:last-child' })).toBeNull()
    expect(screen.getByText('French', { selector: '.lang-tag span:last-child' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'All' }))
    const german = screen.getByText('German', { selector: '.lang-tag span:last-child' }).closest('.ap-lang-card') as HTMLElement
    await user.click(within(german).getByRole('checkbox', { name: /Active/ }))
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ is_active: false })
  })
})

describe('Dashboard overview', () => {
  it('shows only values the APIs returned and is honest that an activity feed does not exist', async () => {
    const day = (d: string, n: number) => ({ date: d, count: n })
    mockApi({
      ...me,
      'GET /admin/overview': () => ({ json: { users_total: 12, learners: 11, admins: 1, disabled_users: 0, active_users_30d: 7, languages_active: 10, courses_total: 6, courses_published: 5, units_total: 40, units_published: 38, vocabulary_total: 339, questions_total: 950, questions_published: 946 } }),
      'GET /admin/analytics': () => ({
        json: {
          days: 30, from_date: '', to_date: '', new_users: [day('2026-10-01', 2), day('2026-10-02', 3)], active_users: [day('2026-10-01', 1), day('2026-10-02', 4)],
          active_summary: { daily: 4, weekly: 6, monthly: 7 }, popular_learning_languages: [{ language_code: 'es', name: 'Spanish', learners: 5 }],
          unit_completion: [], course_completion: [{ course_id: 'c', title: 'Spanish for Beginners (A1)', learners_started: 5, learners_completed: 2, completion_rate_percent: 40 }],
          practice: { answers_total: 0, correct_answers: 0, accuracy_percent: 0, learners: 0, answers_per_day: [] }, exercise_performance: [], hardest_questions: [],
        },
      }),
      'GET /admin/users': () => ({ json: { items: [{ id: 'u', name: 'Ravi K', email: 'r@example.com', role: 'learner', status: 'active', learning_language: { code: 'es', name: 'Spanish', native_name: 'Español' }, level: 'A1', created_at: '2026-10-02T00:00:00Z', last_active_at: '2026-10-02T00:00:00Z' }], total: 1 } }),
      'GET /admin/languages': () => ({ json: [lang('es', 'Spanish')] }),
      'GET /admin/courses': () => ({ json: [course('c', 'es', true)] }),
      'GET /admin/courses/c': () => ({ json: tree(course('c', 'es', true), [unit('u1', true, 4, 4)]) }),
    })
    renderApp(<AdminOverview />, { withAuth: true })
    const totals = within(await screen.findByLabelText('Platform totals'))
    expect(totals.getByText('946')).toBeInTheDocument()
    expect(totals.getByText('339')).toBeInTheDocument()
    expect(screen.getByText(/4 draft, 950 total/)).toBeInTheDocument()
    expect(await screen.findByText('Ravi K')).toBeInTheDocument()
    expect(screen.getByText(/2\/5 learners finished/)).toBeInTheDocument()
    expect(screen.getByText(/event-by-event activity feed is not available/i)).toBeInTheDocument()
  })
})

describe('Users section (learners only)', () => {
  it('has no role filter or role column, and never asks the server for admins', async () => {
    const urls: string[] = []
    mockApi({
      ...me,
      'GET /admin/users': ({ url }) => {
        urls.push(url.search)
        return { json: { items: [{ id: 'u', name: 'Ravi K', email: 'r@example.com', role: 'learner', status: 'active', learning_language: null, level: null, xp_total: 0, current_streak: 0, longest_streak: 0, created_at: '2026-10-02T00:00:00Z', last_active_at: '2026-10-02T00:00:00Z' }], total: 1 } }
      },
    })
    renderApp(<AdminUsers />, { withAuth: true })
    expect(await screen.findByText('Ravi K')).toBeInTheDocument()
    expect(screen.queryByLabelText('Role')).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Role' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Status')).toBeInTheDocument() // the other filter is still there
    expect(urls.every((u) => !u.includes('role'))).toBe(true)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Mascot, type MascotMood } from '../ui/Mascot'
import { RegionScene, sceneForSection, type SceneKind } from '../ui/scenes'
import { WorldMap } from '../features/app/WorldMap'
import { AchievementReveal } from '../features/app/AchievementReveal'
import { beginAchievementWatch, collectNewAchievements, resetAchievementWatch } from '../features/app/achievementWatch'
import type { AchievementItem, CourseDetail, DashboardOut } from '../api/types'
import { mockApi, renderApp } from './utils'

afterEach(() => vi.unstubAllGlobals())
beforeEach(() => { localStorage.clear(); resetAchievementWatch() })

describe('Lumo, the companion', () => {
  const MOODS: MascotMood[] = ['unlock', 'speaking', 'idle', 'greeting', 'teaching', 'listening', 'thinking', 'correct', 'incorrect', 'celebrate', 'achievement', 'loading']

  it('has all ten required states, each drawn as its own state of the same character', () => {
    for (const mood of MOODS) {
      const { container, unmount } = render(<Mascot mood={mood} label={`Lumo ${mood}`} />)
      const svg = container.querySelector('svg')!
      expect(svg).toHaveClass(`mascot-${mood}`)
      expect(screen.getByRole('img', { name: `Lumo ${mood}` })).toBeInTheDocument()
      unmount()
    }
  })

  it('is decorative unless it is given a label', () => {
    const { container } = render(<Mascot mood="greeting" />)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('world scenes', () => {
  it('draw every destination kind and never leak text into the page', () => {
    const kinds: SceneKind[] = ['cloudhaven', 'woods', 'library', 'village', 'portal', 'caverns', 'treasure']
    for (const kind of kinds) {
      const { container, unmount } = render(<RegionScene kind={kind} />)
      expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
      expect(container.textContent).toBe('')
      unmount()
    }
  })

  it('chooses a scene from the section slug and falls back to the portal for unknown sections', () => {
    expect(sceneForSection('foundation')).toBe('woods')
    expect(sceneForSection('everyday-life')).toBe('library')
    expect(sceneForSection('out-and-about')).toBe('village')
    expect(sceneForSection('something-new-from-the-admin')).toBe('portal')
  })
})

const unit = (id: string, slug: string, title: string, status: string, sort: number) => ({
  id, slug, title, status, sort_order: sort, section_id: 's1', description: null, is_locked: status === 'locked', introduction: null, pass_threshold_percent: 70,
})
const course = {
  id: 'c1', title: 'German', level: 'A1', description: null, language: { code: 'de', name: 'German', native_name: 'Deutsch', flag: null },
  sections: [
    { id: 's1', slug: 'foundation', title: 'Foundation', goal: null, sort_order: 1, units: [unit('u1', 'greetings', 'Greetings', 'completed', 1), unit('u2', 'introductions', 'Introductions', 'available', 2)] },
    { id: 's2', slug: 'everyday-life', title: 'Everyday Life', goal: null, sort_order: 2, units: [unit('u3', 'numbers', 'Numbers', 'locked', 1)] },
  ],
} as unknown as CourseDetail

const dash = (recommended?: string, due = 0): DashboardOut => ({
  as_of_date: '2026-01-01',
  welcome: { name: 'Nia Newbie', picture_url: null, interface_language: { code: 'en', name: 'English' }, learning_language: { code: 'de', name: 'German' }, level: 'A1' },
  stats: {
    xp_total: 40, streak: { current: 2, longest: 3, active_today: true, last_active_date: '2026-01-01' },
    daily_goal: { target_xp: 20, earned_today_xp: 10, met: false }, course_progress: { units_completed: 1, units_total: 3, percent: 33 },
  },
  continue_learning: recommended ? { unit_id: recommended, unit_title: 'Introductions', section_title: 'Foundation', status: 'available', section_units_completed: 1, section_units_total: 2, section_percent: 50 } : null,
  path_preview: [],
  revision: { due_count: due, needs_review_count: 0 },
  achievements: { earned_count: 0, total_count: 3, recent: [], next: null },
} as unknown as DashboardOut)

describe('dashboard world map', () => {
  const routes = {
    'GET /courses': () => ({ json: [{ id: 'c1', title: 'German', level: 'A1' }] }),
    'GET /courses/c1': () => ({ json: course }),
  }

  it('shows the real units with their server states; the recommended stop is selected as the current quest and can be entered', async () => {
    mockApi(routes)
    renderApp(<WorldMap dashboard={dash('u2', 4)} />)
    await screen.findAllByText('Whispering Woods')
    expect(screen.getAllByRole('button', { name: /Greetings: Completed/ }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: /Introductions: Ready to start. Next stop/ })[0]).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Current quest', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Enter Introductions' })).toHaveAttribute('href', '/app/learn/unit/u2')
    expect(screen.getByRole('link', { name: /4 words ready for revision/ })).toHaveAttribute('href', '/app/revision')
    expect(screen.getAllByText('Crystal Library').length).toBeGreaterThan(0)
  })

  it('inspecting a locked stop shows why it is closed and offers no way in (the client never unlocks anything)', async () => {
    const user = userEvent.setup()
    mockApi(routes)
    renderApp(<WorldMap dashboard={dash('u2')} />)
    await screen.findAllByText('Whispering Woods')
    await user.click(screen.getAllByRole('button', { name: /Numbers: Locked/ })[0])
    expect(screen.getByText('Pass the unit before it to open this one.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Enter Numbers/ })).toBeNull()
    await user.click(screen.getAllByRole('button', { name: /Greetings: Completed/ })[0])
    expect(screen.getByRole('link', { name: 'Enter Greetings' })).toHaveAttribute('href', '/app/learn/unit/u1')
  })

  it('labels future lands as not open and offers no way in; the speaking caverns is a real route', async () => {
    mockApi(routes)
    renderApp(<WorldMap dashboard={dash()} />)
    await screen.findAllByText('Whispering Woods')
    expect(screen.getByText('Rune Workshop').closest('.world-place')).toHaveClass('is-future')
    expect(screen.getByText('Sky Castle').closest('.world-place')).toHaveClass('is-future')
    expect(screen.queryByRole('link', { name: /Rune Workshop/ })).toBeNull()
    expect(screen.getAllByText('Coming later')).toHaveLength(2)
    expect(screen.getByRole('link', { name: /Echo Caverns/ })).toHaveAttribute('href', '/app/speaking')
  })

  it('says so honestly when there is no course', async () => {
    mockApi({ 'GET /courses': () => ({ json: [] }) })
    renderApp(<WorldMap dashboard={dash()} />)
    expect(await screen.findByText(/not published yet/i)).toBeInTheDocument()
  })
})

const badge = (code: string, earned: boolean): AchievementItem => ({
  code, name: `Badge ${code}`, description: `About ${code}`, icon: 'star', earned, earned_at: earned ? '2026-01-01T00:00:00Z' : null, current: earned ? 1 : 0, threshold: 1, percent: earned ? 100 : 0,
})

describe('achievement rewards', () => {
  it('celebrates only badges the server newly confirmed, once', async () => {
    let earned = ['a']
    mockApi({
      'GET /achievements': () => ({ json: { earned_count: earned.length, total_count: 3, achievements: ['a', 'b', 'c'].map((c) => badge(c, earned.includes(c))) } }),
    })
    await beginAchievementWatch('u1')
    expect(await collectNewAchievements()).toEqual([]) // nothing changed yet
    earned = ['a', 'b']
    const first = await collectNewAchievements()
    expect(first.map((x) => x.code)).toEqual(['b'])
    expect(await collectNewAchievements()).toEqual([]) // the same badge is never reported twice (retries, re-renders)
  })

  it('never guesses: without a baseline (offline at the start) it reports nothing', async () => {
    let fail = true
    mockApi({
      'GET /achievements': () => (fail ? { status: 503, json: { detail: 'down' } } : { json: { earned_count: 1, total_count: 1, achievements: [badge('a', true)] } }),
    })
    await beginAchievementWatch('u2')
    fail = false
    expect(await collectNewAchievements()).toEqual([]) // first successful read becomes the baseline
    expect(await collectNewAchievements()).toEqual([])
  })

  it('a different learner on the same browser starts from their own baseline', async () => {
    let earned = ['a']
    mockApi({ 'GET /achievements': () => ({ json: { earned_count: 1, total_count: 2, achievements: ['a', 'b'].map((c) => badge(c, earned.includes(c))) } }) })
    await beginAchievementWatch('u1')
    earned = ['a', 'b']
    await beginAchievementWatch('u3') // switched user: the baseline is re-taken, so u3 is not shown u1's badge
    expect(await collectNewAchievements()).toEqual([])
  })

  it('reveal dialog: shows the badge and the server-confirmed XP, cycles through several, closes on Continue and on Escape', async () => {
    const onDone = vi.fn()
    const user = userEvent.setup()
    renderApp(<AchievementReveal items={[badge('a', true), badge('b', true)]} xp={25} onDone={onDone} />)
    const dialog = screen.getByRole('dialog', { name: 'Badge a' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText('Achievement unlocked!')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue' })).toHaveFocus())
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByRole('dialog', { name: 'Badge b' })).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onDone).toHaveBeenCalledTimes(1)
    onDone.mockClear()
    await user.keyboard('{Escape}')
    expect(onDone).toHaveBeenCalled()
  })

  it('reveal dialog renders nothing for an empty list', () => {
    const { container } = renderApp(<AchievementReveal items={[]} onDone={() => {}} />)
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })
})

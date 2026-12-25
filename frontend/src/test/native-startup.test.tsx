import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Capacitor } from '@capacitor/core'
import { SplashScreen } from '@capacitor/splash-screen'
import { SocialLogin } from '@capgo/capacitor-social-login'
import { SecureStorage } from '@aparajita/capacitor-secure-storage'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '../auth/auth'
import { resetNativeSessionForTests } from '../auth/nativeSession'
import * as config from '../config'
import { journal } from '../features/speaking/journalStore'
import { I18nProvider } from '../i18n/i18n'
import { AppRoutes } from '../App'
import {
  hasCompletedColdSplash,
  NativeColdLaunchGate,
  resetColdSplashForTests,
  StartupSplash,
} from '../platform/StartupSplash'
import { ToastProvider } from '../ui/primitives'
import { SoundProvider } from '../sound/sound'
import { learner, mockApi, newClient, renderApp } from './utils'

vi.mock('@capacitor/splash-screen', () => ({
  SplashScreen: {
    hide: vi.fn().mockResolvedValue(undefined),
  },
}))

const mockKeystore = new Map<string, string>()

vi.mock('@aparajita/capacitor-secure-storage', () => ({
  SecureStorage: {
    setKeyPrefix: vi.fn().mockResolvedValue(undefined),
    getItem: vi.fn(async (key: string) => mockKeystore.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { mockKeystore.set(key, value) }),
    removeItem: vi.fn(async (key: string) => { mockKeystore.delete(key) }),
  },
}))

vi.mock('@capgo/capacitor-social-login', () => ({
  SocialLogin: {
    initialize: vi.fn().mockResolvedValue(undefined),
    login: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
  },
}))

const SETTINGS = {
  interface_language: { code: 'en', name: 'English', native_name: 'English' },
  learning_language: { code: 'de', name: 'German', native_name: 'Deutsch' },
  level: 'beginner',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const LANGUAGES = [
  {
    code: 'en',
    name: 'English',
    native_name: 'English',
    flag: null,
    interface_sentence: 'Welcome!',
    is_interface_language: true,
    is_learning_language: false,
    learning_status: 'not_offered',
  },
  {
    code: 'de',
    name: 'German',
    native_name: 'Deutsch',
    flag: null,
    interface_sentence: 'Willkommen!',
    is_interface_language: false,
    is_learning_language: true,
    learning_status: 'available',
  },
]

const DASHBOARD = {
  as_of_date: '2026-01-01',
  welcome: {
    name: learner.name,
    picture_url: null,
    interface_language: { code: 'en', name: 'English' },
    learning_language: { code: 'de', name: 'German' },
    level: 'A1',
  },
  stats: {
    xp_total: 120,
    streak: { current: 3, longest: 5, active_today: true, last_active_date: '2026-01-01' },
    daily_goal: { target_xp: 50, earned_today_xp: 20, met: false },
    course_progress: { units_completed: 1, units_total: 3, percent: 33 },
  },
  continue_learning: null,
  path_preview: [],
  revision: { due_count: 0, needs_review_count: 0 },
  achievements: { earned_count: 0, total_count: 3, recent: [], next: null },
}

function renderWithAuthProviders(ui: React.ReactElement, client: QueryClient = newClient()) {
  return render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <I18nProvider language="en">
          <SoundProvider>
            <ToastProvider>{ui}</ToastProvider>
          </SoundProvider>
        </I18nProvider>
      </AuthProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  resetColdSplashForTests()
  resetNativeSessionForTests()
  mockKeystore.clear()
  journal.clear()
  vi.clearAllMocks()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('platform-specific routing & login', () => {
  it('preserves the website landing page and desktop login on web', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false)
    mockApi({
      'GET /auth/me': () => ({ status: 401, json: { detail: 'Not authenticated' } }),
      'GET /languages': () => ({ json: LANGUAGES }),
    })

    const { unmount } = renderApp(<AppRoutes />, { route: '/', withAuth: true })
    expect(await screen.findByText(/One world\. Many languages\./i)).toBeInTheDocument()
    unmount()

    renderApp(<AppRoutes />, { route: '/login', withAuth: true })
    expect(await screen.findByRole('heading', { name: /Welcome to LingoTrack/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Back to the home page/i })).toBeInTheDocument()
    expect(screen.queryByTestId('native-mobile-login')).not.toBeInTheDocument()
  })

  it('skips the landing page on Android and sends anonymous users to native mobile login', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    mockApi({
      'GET /auth/me': () => ({ status: 401, json: { detail: 'Not authenticated' } }),
    })

    renderApp(<AppRoutes />, { route: '/', withAuth: true })
    const loginView = await screen.findByTestId('native-mobile-login')
    expect(loginView).toBeInTheDocument()
    expect(screen.queryByText(/One world\. Many languages\./i)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Welcome to LingoTrack/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy-policy')
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms-of-service')
    expect(screen.queryByRole('link', { name: /Back to the home page/i })).not.toBeInTheDocument()
    expect(document.querySelector('.login-brand')).toBeNull()
    expect(document.querySelector('footer')).toBeNull()
  })

  it('routes authenticated Android users to dashboard when onboarded', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    mockKeystore.set('session', JSON.stringify({ accessToken: 'stored-jwt-1', expiresAt: Date.now() + 60_000 }))
    mockApi({
      'GET /auth/me': () => ({ json: learner }),
      'GET /settings': () => ({ json: SETTINGS }),
      'GET /dashboard': () => ({ json: DASHBOARD }),
      'GET /courses': () => ({ json: [] }),
      'GET /achievements': () => ({ json: [] }),
    })

    renderApp(<AppRoutes />, { route: '/', withAuth: true })
    expect(await screen.findByRole('heading', { name: new RegExp(learner.name.split(' ')[0]) })).toBeInTheDocument()
    expect(screen.queryByText(/One world\. Many languages\./i)).not.toBeInTheDocument()
  })

  it('routes authenticated Android users with incomplete onboarding to /onboarding', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    mockKeystore.set('session', JSON.stringify({ accessToken: 'stored-jwt-2', expiresAt: Date.now() + 60_000 }))
    mockApi({
      'GET /auth/me': () => ({ json: { ...learner, onboarding_completed: false } }),
      'GET /onboarding': () => ({ json: { onboarding_completed: false, settings: null } }),
      'GET /languages': () => ({ json: LANGUAGES }),
    })

    renderApp(<AppRoutes />, { route: '/', withAuth: true })
    expect(await screen.findByText(/Which language do you speak/i)).toBeInTheDocument()
    expect(screen.queryByText(/One world\. Many languages\./i)).not.toBeInTheDocument()
  })

  it('keeps native legal pages linking back to sign-in without website footer', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    mockApi({
      'GET /auth/me': () => ({ status: 401, json: { detail: 'Not authenticated' } }),
    })

    renderApp(<AppRoutes />, { route: '/privacy-policy', withAuth: true })
    expect(await screen.findByRole('heading', { name: /How LingoTrack handles your data/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Back to sign in/i })).toHaveAttribute('href', '/login')
    expect(document.querySelector('footer')).toBeNull()
  })
})

describe('animated cold-launch splash screen', () => {
  it('renders Lumo, multilingual greetings, branding, tagline, hides native splash, and finishes in ~2s', () => {
    vi.useFakeTimers()
    const onFinish = vi.fn()

    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 1
    })

    renderApp(<StartupSplash durationMs={2000} authLoading={false} onFinish={onFinish} />)

    expect(SplashScreen.hide).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('native-startup-splash')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Lumo' })).toBeInTheDocument()
    expect(screen.getByText('Hello')).toBeInTheDocument()
    expect(screen.getByText('नमस्ते')).toBeInTheDocument()
    expect(screen.getByText('ನಮಸ್ಕಾರ')).toBeInTheDocument()
    expect(screen.getByText('Bonjour')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'LingoTrack' })).toBeInTheDocument()
    expect(screen.getByText('Learn. Speak. Explore.')).toBeInTheDocument()
    expect(onFinish).not.toHaveBeenCalled()

    act(() => { vi.advanceTimersByTime(1950) })
    expect(onFinish).not.toHaveBeenCalled()

    act(() => { vi.advanceTimersByTime(60) })
    expect(onFinish).not.toHaveBeenCalled()

    act(() => { vi.advanceTimersByTime(300) })
    expect(onFinish).toHaveBeenCalledTimes(1)
    expect(hasCompletedColdSplash()).toBe(true)
  })

  it('waits gracefully without crashing when backend auth is cold-starting and runs once per launch', async () => {
    vi.useFakeTimers()
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false)
    let resolveAuth: ((value: Response) => void) | null = null
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveAuth = resolve
          }),
      ),
    )

    const { rerender } = renderWithAuthProviders(<NativeColdLaunchGate enabled durationMs={2000} />)
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.getByTestId('native-startup-splash')).toBeInTheDocument()
    expect(resolveAuth).not.toBeNull()

    act(() => { vi.advanceTimersByTime(2050) })
    expect(screen.getByText(/Connecting to your learning world/i)).toBeInTheDocument()
    expect(hasCompletedColdSplash()).toBe(false)

    await act(async () => {
      resolveAuth?.(new Response(JSON.stringify({ detail: 'Not authenticated' }), { status: 401 }))
      for (let i = 0; i < 8; i += 1) await Promise.resolve()
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400)
    })

    expect(hasCompletedColdSplash()).toBe(true)
    expect(screen.queryByTestId('native-startup-splash')).not.toBeInTheDocument()

    rerender(
      <QueryClientProvider client={newClient()}>
        <AuthProvider>
          <I18nProvider language="en">
            <SoundProvider>
              <ToastProvider>
                <NativeColdLaunchGate enabled durationMs={2000} />
              </ToastProvider>
            </SoundProvider>
          </I18nProvider>
        </AuthProvider>
      </QueryClientProvider>,
    )
    expect(screen.queryByTestId('native-startup-splash')).not.toBeInTheDocument()
  })

  it('respects prefers-reduced-motion with a short fade without bouncing delays', () => {
    vi.useFakeTimers()
    const matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
    vi.stubGlobal('matchMedia', matchMedia)

    const onFinish = vi.fn()
    renderApp(<StartupSplash authLoading={false} onFinish={onFinish} />)

    act(() => { vi.advanceTimersByTime(650) })
    act(() => { vi.advanceTimersByTime(100) })
    expect(onFinish).toHaveBeenCalledTimes(1)
  })
})

describe('native Google Sign-In & Keystore persistence', () => {
  it('opens native account selection, exchanges ID token at /auth/google/native, saves in Keystore, and routes to dashboard', async () => {
    vi.spyOn(config, 'isNativePlatform').mockReturnValue(true)
    vi.spyOn(config, 'getGoogleClientId').mockReturnValue('test-web-client-id.apps.googleusercontent.com')
    vi.mocked(SocialLogin.login).mockResolvedValue({
      provider: 'google',
      result: {
        responseType: 'online',
        idToken: 'native-google-id-token',
        accessToken: null,
        profile: { email: learner.email, familyName: 'Learner', givenName: 'Test', id: 'g1', name: learner.name, imageUrl: null },
      },
    })
    journal.set({
      finishedAt: 1,
      languageCode: 'de',
      languageName: 'German',
      level: 'A1',
      seconds: 10,
      mode: 'free',
      character: null,
      quest: null,
      turns: [],
      feedback: null,
    })

    const { calls } = mockApi({
      'POST /auth/google/native': () => ({
        json: { access_token: 'jwt-native-123', token_type: 'bearer', expires_in: 3600, user: learner },
      }),
      'GET /settings': () => ({ json: SETTINGS }),
      'GET /dashboard': () => ({ json: DASHBOARD }),
      'GET /courses': () => ({ json: [] }),
      'GET /achievements': () => ({ json: [] }),
    })

    const user = userEvent.setup()
    renderApp(<AppRoutes />, { route: '/login', withAuth: true })
    const btn = await screen.findByRole('button', { name: 'Continue with Google' })
    await user.click(btn)

    await waitFor(() => expect(SocialLogin.initialize).toHaveBeenCalledWith({
      google: {
        webClientId: 'test-web-client-id.apps.googleusercontent.com',
        mode: 'online',
        skipAuthOnlyAuthorizationAfterSignIn: true,
      },
    }))
    expect(calls.some((c) => c.method === 'POST' && c.path === '/auth/google/native')).toBe(true)
    expect(SecureStorage.setItem).toHaveBeenCalledWith('session', expect.stringContaining('jwt-native-123'))
    expect(localStorage.getItem('session')).toBeNull()
    expect(journal.get()).toBeNull()
    expect(await screen.findByRole('heading', { name: new RegExp(learner.name.split(' ')[0]) })).toBeInTheDocument()
  })

  it('handles native account picker cancellation gracefully without showing an error alert', async () => {
    vi.spyOn(config, 'isNativePlatform').mockReturnValue(true)
    vi.spyOn(config, 'getGoogleClientId').mockReturnValue('test-web-client-id.apps.googleusercontent.com')
    vi.mocked(SocialLogin.login).mockRejectedValue({ code: 'USER_CANCELLED', message: 'User cancelled' })
    mockApi({})

    const user = userEvent.setup()
    renderApp(<AppRoutes />, { route: '/login', withAuth: true })
    await user.click(await screen.findByRole('button', { name: 'Continue with Google' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeEnabled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('restores a Keystore session on launch, attaches Authorization Bearer header, and clears Keystore on 401/logout', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    vi.spyOn(config, 'isNativePlatform').mockReturnValue(true)
    mockKeystore.set('session', JSON.stringify({ accessToken: 'stored-jwt-xyz', expiresAt: Date.now() + 60_000 }))

    const capturedHeaders: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const h = (init?.headers ?? {}) as Record<string, string>
      capturedHeaders.push(h.Authorization ?? h.authorization ?? '')
      const url = new URL(String(_input), 'https://lingotrack-backend-alqd.onrender.com')
      if (url.pathname === '/auth/me') return new Response(JSON.stringify(learner), { status: 200 })
      if (url.pathname === '/languages') return new Response(JSON.stringify(LANGUAGES), { status: 200 })
      if (url.pathname === '/settings') return new Response(JSON.stringify(SETTINGS), { status: 200 })
      if (url.pathname === '/dashboard') return new Response(JSON.stringify(DASHBOARD), { status: 200 })
      if (url.pathname === '/courses') return new Response('[]', { status: 200 })
      if (url.pathname === '/achievements') return new Response('[]', { status: 200 })
      if (url.pathname === '/auth/logout') return new Response(null, { status: 204 })
      return new Response('{}', { status: 200 })
    }))

    renderApp(<AppRoutes />, { route: '/', withAuth: true })
    expect(await screen.findByRole('heading', { name: new RegExp(learner.name.split(' ')[0]) })).toBeInTheDocument()
    expect(capturedHeaders.some((h) => h === 'Bearer stored-jwt-xyz')).toBe(true)

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Logout' }))
    expect(await screen.findByTestId('native-mobile-login')).toBeInTheDocument()
    expect(SecureStorage.removeItem).toHaveBeenCalledWith('session')
    expect(SocialLogin.logout).toHaveBeenCalledWith({ provider: 'google' })
  })
})

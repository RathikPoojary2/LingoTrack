import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as CapApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '../auth/auth'
import { RequireAuth } from '../auth/guards'
import { resetNativeSessionForTests, saveNativeSession } from '../auth/nativeSession'
import { I18nProvider } from '../i18n/i18n'
import { NativeController } from '../platform/NativeController'
import {
  attachNativeAppListeners,
  decideAndroidBack,
  fallbackParentRoute,
  handleVisibilityTransition,
  hasNativeListenersAttached,
  isSafeExternalUrl,
  registerActiveSessionGuard,
  registerBackInterceptor,
  registerBackOverlay,
  resetNativeLifecycleForTests,
  sanitizeBackStack,
  shouldInterceptExternalAnchor,
  shouldRefreshQueryOnResume,
  subscribeAppVisibility,
  type AuthSnapshot,
} from '../platform/nativeLifecycle'
import { hasCompletedColdSplash, resetColdSplashForTests, StartupSplash } from '../platform/StartupSplash'
import { SoundProvider } from '../sound/sound'
import { ToastProvider } from '../ui/primitives'
import { learner, mockApi, newClient } from './utils'

type ListenerFn = (payload?: unknown) => void
const appListeners = new Map<string, ListenerFn[]>()

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(async (eventName: string, fn: ListenerFn) => {
      const list = appListeners.get(eventName) ?? []
      list.push(fn)
      appListeners.set(eventName, list)
      return {
        remove: vi.fn(async () => {
          const cur = appListeners.get(eventName) ?? []
          appListeners.set(
            eventName,
            cur.filter((item) => item !== fn),
          )
        }),
      }
    }),
    exitApp: vi.fn().mockResolvedValue(undefined),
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

const LEARNER_AUTH: AuthSnapshot = { status: 'authenticated', isAdmin: false, onboardingCompleted: true }
const ADMIN_AUTH: AuthSnapshot = { status: 'authenticated', isAdmin: true, onboardingCompleted: true }
const ANON_AUTH: AuthSnapshot = { status: 'anonymous', isAdmin: false, onboardingCompleted: false }

function emitAppEvent(name: string, payload?: unknown) {
  for (const fn of appListeners.get(name) ?? []) {
    fn(payload)
  }
}

beforeEach(() => {
  appListeners.clear()
  mockKeystore.clear()
  resetNativeLifecycleForTests()
  resetNativeSessionForTests()
  resetColdSplashForTests()
  vi.clearAllMocks()
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
})

afterEach(() => {
  resetNativeLifecycleForTests()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Android back navigation decisions', () => {
  it('closes overlays in LIFO order before leaving or navigating backward', () => {
    const first = vi.fn()
    const second = vi.fn()
    const unregisterFirst = registerBackOverlay(first)
    const unregisterSecond = registerBackOverlay(second)

    const d1 = decideAndroidBack({
      stack: [{ pathname: '/app', search: '' }, { pathname: '/app/learn', search: '' }],
      currentRoute: { pathname: '/app/learn', search: '' },
      auth: LEARNER_AUTH,
    })
    expect(d1).toEqual({ type: 'consume-overlay' })
    unregisterSecond()

    const d2 = decideAndroidBack({
      stack: [{ pathname: '/app', search: '' }, { pathname: '/app/learn', search: '' }],
      currentRoute: { pathname: '/app/learn', search: '' },
      auth: LEARNER_AUTH,
    })
    expect(d2).toEqual({ type: 'consume-overlay' })
    unregisterFirst()

    const d3 = decideAndroidBack({
      stack: [{ pathname: '/app', search: '' }, { pathname: '/app/learn', search: '' }],
      currentRoute: { pathname: '/app/learn', search: '' },
      auth: LEARNER_AUTH,
    })
    expect(d3).toEqual({ type: 'navigate', to: '/app', stackTopIndex: 0 })
  })

  it('asks confirmation before leaving an active learning or speaking session', () => {
    const onConfirmLeave = vi.fn()
    const unregisterGuard = registerActiveSessionGuard(() => ({
      title: 'Leave this activity?',
      message: 'Your progress in this lesson step is not finished yet. Leave anyway?',
      confirmLabel: 'Leave',
      cancelLabel: 'Keep going',
      onConfirmLeave,
    }))

    const decision = decideAndroidBack({
      stack: [{ pathname: '/app', search: '' }, { pathname: '/app/learn/unit/u1/lesson', search: '' }],
      currentRoute: { pathname: '/app/learn/unit/u1/lesson', search: '' },
      auth: LEARNER_AUTH,
    })
    expect(decision.type).toBe('confirm-session-leave')
    unregisterGuard()
  })

  it('runs step-back interceptors cleanly when no overlay or active session guard blocks it', () => {
    const unregister = registerBackInterceptor(() => true)
    const decision = decideAndroidBack({
      stack: [{ pathname: '/onboarding', search: '' }],
      currentRoute: { pathname: '/onboarding', search: '' },
      auth: { status: 'authenticated', isAdmin: false, onboardingCompleted: false },
    })
    expect(decision).toEqual({ type: 'consume-interceptor' })
    unregister()
  })

  it('strips landing page, login, and unauthorized routes from the Android back stack', () => {
    const sanitizedLearner = sanitizeBackStack(
      [
        { pathname: '/', search: '' },
        { pathname: '/login', search: '' },
        { pathname: '/admin/users', search: '' },
        { pathname: '/app', search: '' },
        { pathname: '/app/learn', search: '' },
      ],
      LEARNER_AUTH,
    )
    expect(sanitizedLearner).toEqual([
      { pathname: '/app', search: '' },
      { pathname: '/app/learn', search: '' },
    ])

    const sanitizedAnon = sanitizeBackStack(
      [
        { pathname: '/app', search: '' },
        { pathname: '/app/speaking', search: '?area=free' },
        { pathname: '/login', search: '' },
        { pathname: '/privacy-policy', search: '' },
      ],
      ANON_AUTH,
    )
    expect(sanitizedAnon).toEqual([
      { pathname: '/login', search: '' },
      { pathname: '/privacy-policy', search: '' },
    ])

    const sanitizedAdmin = sanitizeBackStack(
      [
        { pathname: '/app/learn', search: '' },
        { pathname: '/admin', search: '' },
        { pathname: '/admin/email', search: '' },
      ],
      ADMIN_AUTH,
    )
    expect(sanitizedAdmin).toEqual([
      { pathname: '/admin', search: '' },
      { pathname: '/admin/email', search: '' },
    ])
  })

  it('returns to the dashboard from primary feature pages when no prior history exists, and confirms exit on roots', () => {
    expect(fallbackParentRoute('/app/vocabulary', '', LEARNER_AUTH)).toBe('/app')
    expect(fallbackParentRoute('/app/learn/unit/u1', '', LEARNER_AUTH)).toBe('/app/learn')
    expect(fallbackParentRoute('/app/speaking', '?area=free', LEARNER_AUTH)).toBe('/app/speaking?area=map')
    expect(fallbackParentRoute('/admin/users', '', ADMIN_AUTH)).toBe('/admin')
    expect(fallbackParentRoute('/privacy-policy', '', ANON_AUTH)).toBe('/login')

    expect(
      decideAndroidBack({
        stack: [{ pathname: '/app/practice', search: '' }],
        currentRoute: { pathname: '/app/practice', search: '' },
        auth: LEARNER_AUTH,
      }),
    ).toEqual({ type: 'navigate', to: '/app' })

    expect(
      decideAndroidBack({
        stack: [{ pathname: '/app', search: '' }],
        currentRoute: { pathname: '/app', search: '' },
        auth: LEARNER_AUTH,
      }),
    ).toEqual({ type: 'confirm-exit' })

    expect(
      decideAndroidBack({
        stack: [{ pathname: '/login', search: '' }],
        currentRoute: { pathname: '/login', search: '' },
        auth: ANON_AUTH,
      }),
    ).toEqual({ type: 'confirm-exit' })
  })
})

describe('Native lifecycle deduplication, external links & query refresh', () => {
  it('registers @capacitor/app listeners only once across repeated attach calls', async () => {
    const clean1 = attachNativeAppListeners({ onBackButton: vi.fn() })
    const clean2 = attachNativeAppListeners({ onBackButton: vi.fn() })
    await act(async () => {
      await Promise.resolve()
    })

    expect(hasNativeListenersAttached()).toBe(true)
    expect(CapApp.addListener).toHaveBeenCalledTimes(4)
    expect(appListeners.get('backButton')).toHaveLength(1)

    clean2()
    clean1()
  })

  it('deduplicates pause/appStateChange(false) and resume/appStateChange(true) transitions', () => {
    const onForeground = vi.fn()
    const onBackground = vi.fn()
    const sub = vi.fn()
    const unsub = subscribeAppVisibility(sub)

    attachNativeAppListeners({ onForeground, onBackground })

    handleVisibilityTransition(false, 1000)
    handleVisibilityTransition(false, 1050)
    expect(onBackground).toHaveBeenCalledTimes(1)
    expect(sub).toHaveBeenCalledTimes(1)
    expect(sub).toHaveBeenLastCalledWith(false)

    handleVisibilityTransition(true, 46_000)
    handleVisibilityTransition(true, 46_020)
    expect(onForeground).toHaveBeenCalledTimes(1)
    expect(onForeground).toHaveBeenCalledWith(45_000)
    expect(sub).toHaveBeenCalledTimes(2)
    expect(sub).toHaveBeenLastCalledWith(true)

    unsub()
  })

  it('validates external URLs safely and protects active practice/lesson query caches on resume', () => {
    expect(isSafeExternalUrl('https://developers.google.com/terms/api-services-user-data-policy')).toBe(true)
    expect(isSafeExternalUrl('mailto:rathikpoojary948@gmail.com')).toBe(true)
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeExternalUrl('data:text/html,hi')).toBe(false)

    const extAnchor = document.createElement('a')
    extAnchor.setAttribute('href', 'https://lingo-track-lake.vercel.app')
    expect(shouldInterceptExternalAnchor(extAnchor, 'https://localhost')).toBe('https://lingo-track-lake.vercel.app/')

    const localAnchor = document.createElement('a')
    localAnchor.setAttribute('href', '/privacy-policy')
    expect(shouldInterceptExternalAnchor(localAnchor, 'https://localhost')).toBeNull()

    const fakeStale = (queryKey: unknown[], stale = true) =>
      ({ queryKey, isStale: () => stale }) as unknown as Parameters<typeof shouldRefreshQueryOnResume>[0]

    expect(shouldRefreshQueryOnResume(fakeStale(['speaking', 'journal'], false))).toBe(true)
    expect(shouldRefreshQueryOnResume(fakeStale(['dashboard'], true))).toBe(true)
    expect(shouldRefreshQueryOnResume(fakeStale(['practice', 'set', 'mixed', 0], true))).toBe(false)
    expect(shouldRefreshQueryOnResume(fakeStale(['unit-questions', 'u1', false], true))).toBe(false)
  })
})

describe('NativeController integration (confirm exit, session revalidation & resume without splash)', () => {
  it('shows exit confirmation on root dashboard, dismisses on second back press, and calls exitApp on confirm', async () => {
    const user = userEvent.setup()
    await saveNativeSession('valid-token', 3600)
    mockApi({
      'GET /auth/me': () => ({ json: learner }),
    })

    const client: QueryClient = newClient()
    render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <I18nProvider language="en">
            <SoundProvider>
              <ToastProvider>
                <MemoryRouter initialEntries={['/app']}>
                  <NativeController enabled />
                  <Routes>
                    <Route path="/app" element={<h1>Dashboard Home</h1>} />
                    <Route path="/login" element={<h1>Sign In Screen</h1>} />
                  </Routes>
                </MemoryRouter>
              </ToastProvider>
            </SoundProvider>
          </I18nProvider>
        </AuthProvider>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Dashboard Home')).toBeInTheDocument()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
      emitAppEvent('backButton', { canGoBack: false })
    })

    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    expect(screen.getByText('Exit LingoTrack?')).toBeInTheDocument()

    // Pressing Back again closes the confirmation dialog without exiting.
    await act(async () => {
      emitAppEvent('backButton', { canGoBack: false })
    })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(CapApp.exitApp).not.toHaveBeenCalled()

    // Pressing Back then tapping Exit app exits cleanly.
    await act(async () => {
      emitAppEvent('backButton', { canGoBack: false })
    })
    const exitBtn = await screen.findByRole('button', { name: 'Exit app' })
    await user.click(exitBtn)
    expect(CapApp.exitApp).toHaveBeenCalledTimes(1)
  })

  it('keeps authenticated session intact on transient offline resume, handles 401 expiry, and does not replay splash', async () => {
    await saveNativeSession('valid-token', 3600)
    let meCall = 0
    mockApi({
      'GET /auth/me': () => {
        meCall += 1
        if (meCall === 1) return { json: learner }
        if (meCall === 2) return { status: 503, json: { detail: 'Waking up' } }
        return { status: 401, json: { detail: 'Session expired' } }
      },
    })

    // Simulate cold splash already finished before app was backgrounded.
    vi.useFakeTimers()
    const { unmount } = render(
      <I18nProvider language="en">
        <StartupSplash durationMs={100} authLoading={false} onFinish={() => {}} />
      </I18nProvider>,
    )
    act(() => {
      vi.advanceTimersByTime(150)
    })
    act(() => {
      vi.advanceTimersByTime(300)
    })
    expect(hasCompletedColdSplash()).toBe(true)
    unmount()
    vi.useRealTimers()

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
    const client: QueryClient = newClient()
    render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <I18nProvider language="en">
            <SoundProvider>
              <ToastProvider>
                <MemoryRouter initialEntries={['/app']}>
                  <NativeController enabled />
                  <Routes>
                    <Route path="/app" element={<RequireAuth><h1>Learner Home</h1></RequireAuth>} />
                    <Route path="/login" element={<h1>Login Screen</h1>} />
                  </Routes>
                </MemoryRouter>
              </ToastProvider>
            </SoundProvider>
          </I18nProvider>
        </AuthProvider>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Learner Home')).toBeInTheDocument()
    await act(async () => {
      await Promise.resolve()
    })

    // Background and resume after 90s with server temporarily 503 -> learner stays on screen safely.
    await act(async () => {
      handleVisibilityTransition(false, 1_000_000)
      handleVisibilityTransition(true, 1_090_000)
      await Promise.resolve()
    })
    expect(screen.getByText('Learner Home')).toBeInTheDocument()
    expect(hasCompletedColdSplash()).toBe(true)
    expect(meCall).toBe(2)

    // Subsequent resume gets 401 -> session invalidated gracefully.
    nowSpy.mockReturnValue(1_200_000)
    await act(async () => {
      handleVisibilityTransition(false, 1_200_000)
      handleVisibilityTransition(true, 1_290_000)
      await Promise.resolve()
    })
    expect(meCall).toBe(3)
    expect(await screen.findByText('Login Screen')).toBeInTheDocument()
  })
})

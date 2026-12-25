import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { StatusBar, Style } from '@capacitor/status-bar'
import { ApiError } from './api/client'
import { settings } from './api/endpoints'
import { AuthProvider, useAuth } from './auth/auth'
import { RequireAdmin, RequireAuth, RequireLearner, RequireOnboarded, Splash } from './auth/guards'
import { isNativePlatform } from './config'
import { I18nProvider } from './i18n/i18n'
import { readVisitorLanguage, saveVisitorLanguage, VisitorLangContext } from './i18n/visitor'
import { NativeController } from './platform/NativeController'
import { hasCompletedColdSplash, NativeColdLaunchGate } from './platform/StartupSplash'
import { SoundProvider } from './sound/sound'
import { ErrorState, ToastProvider } from './ui/primitives'
import { CloudShader } from './ui/CloudShader'
import { LumoAssistant } from './features/assistant/LumoAssistant'
import AppLayout from './features/app/AppLayout'
import LandingPage from './features/landing/LandingPage'
import LoginPage from './features/landing/LoginPage'
import UnsubscribePage from './features/landing/UnsubscribePage'

const PrivacyPolicyPage = lazy(() => import('./features/legal/PrivacyPolicyPage'))
const TermsOfServicePage = lazy(() => import('./features/legal/TermsOfServicePage'))

// Heavier or rarely used screens load on demand to keep the first page light on mobile.
const Onboarding = lazy(() => import('./features/onboarding/Onboarding'))
const Dashboard = lazy(() => import('./features/app/Dashboard'))
const LearnPath = lazy(() => import('./features/learn/LearnPath'))
const UnitOverview = lazy(() => import('./features/learn/UnitOverview'))
const LessonPlayer = lazy(() => import('./features/learn/LessonPlayer'))
const PracticeIndex = lazy(() => import('./features/app/Practice').then((m) => ({ default: m.PracticeIndex })))
const PracticeRun = lazy(() => import('./features/app/Practice').then((m) => ({ default: m.PracticeRun })))
const Revision = lazy(() => import('./features/app/Revision'))
const Vocabulary = lazy(() => import('./features/app/Vocabulary'))
const Achievements = lazy(() => import('./features/app/Achievements'))
const Settings = lazy(() => import('./features/app/Settings'))
const Languages = lazy(() => import('./features/app/Languages'))
const AdminEmail = lazy(() => import('./features/admin/AdminEmail'))
const Speaking = lazy(() => import('./features/speaking/Speaking'))
const AdminLayout = lazy(() => import('./features/admin/AdminLayout'))
const AdminOverview = lazy(() => import('./features/admin/AdminOverview'))
const AdminUsers = lazy(() => import('./features/admin/AdminUsers'))
const AdminContent = lazy(() => import('./features/admin/AdminContent'))
const AdminQuestions = lazy(() => import('./features/admin/AdminQuestions'))
const AdminLanguages = lazy(() => import('./features/admin/AdminLanguages'))
const AdminUnits = lazy(() => import('./features/admin/AdminUnits'))
const AdminVocabulary = lazy(() => import('./features/admin/AdminVocabulary'))
const AdminAnalytics = lazy(() => import('./features/admin/AdminAnalytics'))
const AdminActivity = lazy(() => import('./features/admin/AdminMisc').then((m) => ({ default: m.AdminActivity })))
const AdminSettings = lazy(() => import('./features/admin/AdminMisc').then((m) => ({ default: m.AdminSettings })))

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        // Do not hammer the API on client errors; retry transient failures & Render cold starts twice with short backoff.
        retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 4000),
      },
    },
  })
}

/**
 * Chooses the interface language: the saved setting of a signed-in learner, otherwise the visitor's own choice from the
 * landing-page switcher (stored on this device only).
 */
function LanguageBridge({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [visitor, setVisitor] = useState(readVisitorLanguage)
  const enabled = !!user?.onboarding_completed
  const q = useQuery({ queryKey: ['settings'], queryFn: settings.get, enabled, staleTime: 60_000 })
  const setLanguage = useCallback((code: string) => {
    setVisitor(code)
    saveVisitorLanguage(code)
  }, [])
  const ctx = useMemo(() => ({ language: visitor, setLanguage }), [visitor, setLanguage])
  const language = enabled ? (q.data?.interface_language.code ?? visitor) : visitor
  return (
    <VisitorLangContext.Provider value={ctx}>
      <I18nProvider language={language}>{children}</I18nProvider>
    </VisitorLangContext.Provider>
  )
}

function LearnerShell() {
  return (
    <>
      <Outlet />
      <LumoAssistant />
    </>
  )
}

function PlayerShell() {
  return (
    <main id="main" tabIndex={-1} data-lumo-scope>
      <Outlet />
    </main>
  )
}

function NativeEntryRedirect() {
  const { state, user, isAdmin, refresh } = useAuth()
  if (state.status === 'loading') {
    if (!hasCompletedColdSplash()) return null
    return <Splash />
  }
  if (state.status === 'error') {
    return (
      <div className="container app-fallback">
        <ErrorState error={state.error} onRetry={() => void refresh()} />
      </div>
    )
  }
  if (state.status === 'authenticated') {
    if (isAdmin) return <Navigate to="/admin" replace />
    if (user && !user.onboarding_completed) return <Navigate to="/onboarding" replace />
    return <Navigate to="/app" replace />
  }
  return <Navigate to="/login" replace />
}

function HomeRoute() {
  return isNativePlatform() ? <NativeEntryRedirect /> : <LandingPage />
}

export function AppRoutes() {
  return (
    <Suspense fallback={<Splash />}>
      <Routes>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/terms-of-service" element={<TermsOfServicePage />} />
        <Route path="/unsubscribe" element={<UnsubscribePage />} />
        <Route path="/onboarding" element={<RequireAuth><RequireLearner><Onboarding /></RequireLearner></RequireAuth>} />

        <Route element={<RequireAuth><RequireOnboarded><LearnerShell /></RequireOnboarded></RequireAuth>}>
          <Route path="/app" element={<AppLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="learn" element={<LearnPath />} />
            <Route path="learn/unit/:unitId" element={<UnitOverview />} />
            <Route path="practice" element={<PracticeIndex />} />
            <Route path="revision" element={<Revision />} />
            <Route path="vocabulary" element={<Vocabulary />} />
            <Route path="achievements" element={<Achievements />} />
            <Route path="speaking" element={<Speaking />} />
            <Route path="languages" element={<Languages />} />
            <Route path="settings" element={<Settings />} />
          </Route>
          {/* Full-screen player routes (no sidebar) */}
          <Route element={<PlayerShell />}>
            <Route path="/app/learn/unit/:unitId/lesson" element={<LessonPlayer />} />
            <Route path="/app/practice/:category" element={<PracticeRun />} />
          </Route>
        </Route>

        <Route path="/admin" element={<RequireAuth><RequireAdmin><AdminLayout /></RequireAdmin></RequireAuth>}>
          <Route index element={<AdminOverview />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="courses" element={<AdminContent />} />
          <Route path="content" element={<Navigate to="/admin/courses" replace />} />
          <Route path="content/units" element={<AdminUnits />} />
          <Route path="questions" element={<AdminQuestions />} />
          <Route path="vocabulary" element={<AdminVocabulary />} />
          <Route path="languages" element={<AdminLanguages />} />
          <Route path="email" element={<AdminEmail />} />
          <Route path="analytics" element={<AdminAnalytics />} />
          <Route path="activity" element={<AdminActivity />} />
          <Route path="settings" element={<AdminSettings />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}

function NativeSystemBarSync({ native }: { native: boolean }) {
  const { pathname } = useLocation()
  const darkHeader = pathname === '/admin' || pathname.startsWith('/admin/')
  useEffect(() => {
    if (!native) return
    void StatusBar.setOverlaysWebView({ overlay: true }).catch(() => {})
    void StatusBar.setStyle({ style: darkHeader ? Style.Dark : Style.Light }).catch(() => {})
    void StatusBar.setBackgroundColor({ color: darkHeader ? '#151a52' : '#8FD2F6' }).catch(() => {})
  }, [native, darkHeader])
  return null
}

export default function App({ client }: { client?: QueryClient }) {
  const qc = client ?? makeQueryClient()
  const native = isNativePlatform()
  return (
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <LanguageBridge>
          <SoundProvider>
            <ToastProvider>
              <div className="site-sky" aria-hidden>
                <CloudShader maxPixelRatio={1} />
              </div>
              <BrowserRouter>
                <NativeSystemBarSync native={native} />
                <NativeColdLaunchGate enabled={native} />
                <NativeController enabled={native} />
                <AppRoutes />
              </BrowserRouter>
            </ToastProvider>
          </SoundProvider>
        </LanguageBridge>
      </AuthProvider>
    </QueryClientProvider>
  )
}

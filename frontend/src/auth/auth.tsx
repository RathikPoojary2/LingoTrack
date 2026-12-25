import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { auth } from '../api/endpoints'
import { ApiError, onUnauthorized } from '../api/client'
import type { UserProfile } from '../api/types'
import { isNativePlatform } from '../config'
import { resetAchievementWatch } from '../features/app/achievementWatch'
import { clearJournalSubmissions, journal } from '../features/speaking/journalStore'
import {
  clearNativeSession,
  getActiveBearerToken,
  getActiveRefreshToken,
  hasUsableRefreshSession,
  hydrateNativeSession,
  refreshNativeSessionWithOutcome,
  saveNativeSession,
  signInWithNativeGoogle,
} from './nativeSession'

type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous'; expired: boolean }
  | { status: 'authenticated'; user: UserProfile }
  | { status: 'error'; error: ApiError }

interface AuthApi {
  state: AuthState
  user: UserProfile | null
  isAdmin: boolean
  /** Exchange a Google ID token for the backend session cookie (web). Throws ApiError (403 = disabled account). */
  signIn: (credential: string) => Promise<UserProfile>
  /** Open native Android Google account chooser, exchange ID token, and persist rotating session in Android Keystore. */
  signInNative: () => Promise<UserProfile>
  signOut: () => Promise<void>
  /** Re-read /auth/me (after onboarding changes onboarding_completed). */
  refresh: () => Promise<void>
  /** Silently verify/refresh an active session when returning to foreground without losing offline state. */
  revalidate: (opts?: { forceServerCheck?: boolean }) => Promise<void>
}

const AuthContext = createContext<AuthApi | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })
  const stateRef = useRef<AuthState>(state)
  stateRef.current = state
  const queryClient = useQueryClient()

  const clearPrivateClientState = useCallback(() => {
    journal.clear()
    clearJournalSubmissions()
    resetAchievementWatch()
    queryClient.clear()
  }, [queryClient])

  const load = useCallback(async () => {
    const native = isNativePlatform()
    if (native) {
      const hasSession = await hydrateNativeSession()
      if (!hasSession) {
        clearPrivateClientState()
        setState({ status: 'anonymous', expired: false })
        return
      }
      if (!getActiveBearerToken() && hasUsableRefreshSession()) {
        const outcome = await refreshNativeSessionWithOutcome()
        if (outcome === 'revoked') {
          clearPrivateClientState()
          setState({ status: 'anonymous', expired: true })
          return
        }
        if (outcome === 'transient') {
          setState({
            status: 'error',
            error: new ApiError(0, 'Cannot reach the server to restore your session. Please try again.', { network: true }),
          })
          return
        }
      }
    }
    try {
      const user = await auth.me()
      setState({ status: 'authenticated', user })
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        if (native) await clearNativeSession()
        clearPrivateClientState()
        setState({ status: 'anonymous', expired: native })
      } else if (err instanceof ApiError && err.status === 403) {
        if (native) await clearNativeSession()
        clearPrivateClientState()
        setState({ status: 'error', error: err })
      } else {
        setState({ status: 'error', error: err instanceof ApiError ? err : new ApiError(0, 'Unexpected error') })
      }
    }
  }, [clearPrivateClientState])

  useEffect(() => {
    void load()
  }, [load])

  // An expired or revoked session anywhere in the app returns the learner to sign-in.
  useEffect(() => {
    onUnauthorized(() => {
      if (isNativePlatform()) void clearNativeSession()
      clearPrivateClientState()
      setState((prev) => (prev.status === 'authenticated' ? { status: 'anonymous', expired: true } : prev))
    })
    return () => onUnauthorized(null)
  }, [clearPrivateClientState])

  const signIn = useCallback(
    async (credential: string) => {
      const user = await auth.google(credential)
      clearPrivateClientState()
      setState({ status: 'authenticated', user })
      return user
    },
    [clearPrivateClientState],
  )

  const signInNative = useCallback(async () => {
    const credential = await signInWithNativeGoogle()
    const session = await auth.googleNative(credential)
    await saveNativeSession(
      session.access_token,
      session.expires_in,
      session.refresh_token,
      session.refresh_expires_in,
    )
    clearPrivateClientState()
    setState({ status: 'authenticated', user: session.user })
    return session.user
  }, [clearPrivateClientState])

  const signOut = useCallback(async () => {
    const refreshToken = isNativePlatform() ? getActiveRefreshToken() : null
    try {
      await auth.logout(refreshToken)
    } catch {
      /* even if the call fails, drop local state so the UI is signed out */
    }
    if (isNativePlatform()) await clearNativeSession()
    clearPrivateClientState()
    setState({ status: 'anonymous', expired: false })
  }, [clearPrivateClientState])

  const revalidate = useCallback(
    async (opts?: { forceServerCheck?: boolean }) => {
      if (stateRef.current.status !== 'authenticated') return
      const native = isNativePlatform()
      if (native) {
        const hasSession = await hydrateNativeSession()
        if (!hasSession) {
          await clearNativeSession()
          clearPrivateClientState()
          setState({ status: 'anonymous', expired: true })
          return
        }
        if (!getActiveBearerToken()) {
          if (!hasUsableRefreshSession()) {
            await clearNativeSession()
            clearPrivateClientState()
            setState({ status: 'anonymous', expired: true })
            return
          }
          const outcome = await refreshNativeSessionWithOutcome()
          if (outcome === 'revoked') {
            await clearNativeSession()
            clearPrivateClientState()
            setState({ status: 'anonymous', expired: true })
            return
          }
          if (outcome === 'transient') {
            return
          }
        }
        if (!opts?.forceServerCheck) return
      } else if (!opts?.forceServerCheck) {
        return
      }
      try {
        const user = await auth.me()
        setState((prev) => {
          if (
            prev.status === 'authenticated' &&
            prev.user.id === user.id &&
            prev.user.role === user.role &&
            prev.user.onboarding_completed === user.onboarding_completed &&
            prev.user.name === user.name &&
            prev.user.picture_url === user.picture_url
          ) {
            return prev
          }
          return { status: 'authenticated', user }
        })
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          if (native) await clearNativeSession()
          clearPrivateClientState()
          setState({ status: 'anonymous', expired: true })
        } else if (err instanceof ApiError && err.status === 403) {
          if (native) await clearNativeSession()
          clearPrivateClientState()
          setState({ status: 'error', error: err })
        }
        // Network or 5xx errors keep the current authenticated session and cached progress intact until connectivity returns.
      }
    },
    [clearPrivateClientState],
  )

  const value = useMemo<AuthApi>(() => {
    const user = state.status === 'authenticated' ? state.user : null
    return { state, user, isAdmin: user?.role === 'admin', signIn, signInNative, signOut, refresh: load, revalidate }
  }, [state, signIn, signInNative, signOut, load, revalidate])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

/** Optional read-only user accessor for components also rendered in AuthProvider-free unit tests. */
export function useOptionalAuthUser(): UserProfile | null {
  return useContext(AuthContext)?.user ?? null
}

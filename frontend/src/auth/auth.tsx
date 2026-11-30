import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { auth } from '../api/endpoints'
import { ApiError, onUnauthorized } from '../api/client'
import type { UserProfile } from '../api/types'

type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous'; expired: boolean }
  | { status: 'authenticated'; user: UserProfile }
  | { status: 'error'; error: ApiError }

interface AuthApi {
  state: AuthState
  user: UserProfile | null
  isAdmin: boolean
  /** Exchange a Google ID token for the backend session cookie. Throws ApiError (403 = disabled account). */
  signIn: (credential: string) => Promise<UserProfile>
  signOut: () => Promise<void>
  /** Re-read /auth/me (after onboarding changes onboarding_completed). */
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthApi | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })
  const queryClient = useQueryClient()

  const load = useCallback(async () => {
    try {
      const user = await auth.me()
      setState({ status: 'authenticated', user })
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setState({ status: 'anonymous', expired: false })
      else setState({ status: 'error', error: err instanceof ApiError ? err : new ApiError(0, 'Unexpected error') })
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // An expired or revoked session anywhere in the app returns the learner to sign-in.
  useEffect(() => {
    onUnauthorized(() => {
      queryClient.clear()
      setState((prev) => (prev.status === 'authenticated' ? { status: 'anonymous', expired: true } : prev))
    })
    return () => onUnauthorized(null)
  }, [queryClient])

  const signIn = useCallback(
    async (credential: string) => {
      const user = await auth.google(credential)
      queryClient.clear()
      setState({ status: 'authenticated', user })
      return user
    },
    [queryClient],
  )

  const signOut = useCallback(async () => {
    try {
      await auth.logout()
    } catch {
      /* even if the call fails, drop local state so the UI is signed out */
    }
    queryClient.clear()
    setState({ status: 'anonymous', expired: false })
  }, [queryClient])

  const value = useMemo<AuthApi>(() => {
    const user = state.status === 'authenticated' ? state.user : null
    return { state, user, isAdmin: user?.role === 'admin', signIn, signOut, refresh: load }
  }, [state, signIn, signOut, load])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}

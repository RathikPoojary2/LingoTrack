import { SocialLogin } from '@capgo/capacitor-social-login'
import { SecureStorage } from '@aparajita/capacitor-secure-storage'
import { getGoogleClientId, isNativePlatform, resolveApiBaseUrl } from '../config'
import type { NativeAuthResponse } from '../api/types'

const KEY_PREFIX = 'lingotrack_auth_'
const SESSION_KEY = 'session'
const EXPIRY_SKEW_MS = 5_000
const PROACTIVE_REFRESH_SKEW_MS = 60_000
const REFRESH_TIMEOUT_MS = 20_000

interface StoredNativeSession {
  accessToken: string
  expiresAt: number
  refreshToken?: string
  refreshExpiresAt?: number
}

export type RefreshOutcome = 'refreshed' | 'revoked' | 'transient'

export class NativeSignInCancelledError extends Error {
  constructor() {
    super('Sign-in was cancelled')
    this.name = 'NativeSignInCancelledError'
  }
}

let activeToken: string | null = null
let activeExpiresAt = 0
let activeRefreshToken: string | null = null
let activeRefreshExpiresAt = 0
let prefixReady = false
let socialInitialized = false
let refreshInFlight: Promise<RefreshOutcome> | null = null

export function resetNativeSessionForTests(): void {
  activeToken = null
  activeExpiresAt = 0
  activeRefreshToken = null
  activeRefreshExpiresAt = 0
  prefixReady = false
  socialInitialized = false
  refreshInFlight = null
}

async function ensureStoragePrefix(): Promise<void> {
  if (prefixReady) return
  await SecureStorage.setKeyPrefix(KEY_PREFIX)
  prefixReady = true
}

export function getActiveBearerToken(): string | null {
  if (!isNativePlatform() || !activeToken) return null
  if (Date.now() >= activeExpiresAt - EXPIRY_SKEW_MS) {
    activeToken = null
    activeExpiresAt = 0
    return null
  }
  return activeToken
}

export function getActiveRefreshToken(): string | null {
  if (!isNativePlatform() || !activeRefreshToken) return null
  if (Date.now() >= activeRefreshExpiresAt - EXPIRY_SKEW_MS) {
    activeRefreshToken = null
    activeRefreshExpiresAt = 0
    return null
  }
  return activeRefreshToken
}

export function hasUsableRefreshSession(): boolean {
  return getActiveRefreshToken() !== null
}

export function shouldProactivelyRefresh(): boolean {
  if (!isNativePlatform() || !hasUsableRefreshSession()) return false
  if (!activeToken) return true
  return Date.now() >= activeExpiresAt - PROACTIVE_REFRESH_SKEW_MS
}

export async function hydrateNativeSession(): Promise<boolean> {
  if (!isNativePlatform()) return false
  try {
    await ensureStoragePrefix()
    const raw = await SecureStorage.getItem(SESSION_KEY)
    if (!raw) {
      activeToken = null
      activeExpiresAt = 0
      activeRefreshToken = null
      activeRefreshExpiresAt = 0
      return false
    }
    const parsed = JSON.parse(raw) as Partial<StoredNativeSession>
    const now = Date.now()

    const accessValid =
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken.length > 0 &&
      typeof parsed.expiresAt === 'number' &&
      now < parsed.expiresAt - EXPIRY_SKEW_MS

    const refreshValid =
      typeof parsed.refreshToken === 'string' &&
      parsed.refreshToken.length > 0 &&
      typeof parsed.refreshExpiresAt === 'number' &&
      now < parsed.refreshExpiresAt - EXPIRY_SKEW_MS

    activeToken = accessValid ? parsed.accessToken! : null
    activeExpiresAt = accessValid ? parsed.expiresAt! : 0
    activeRefreshToken = refreshValid ? parsed.refreshToken! : null
    activeRefreshExpiresAt = refreshValid ? parsed.refreshExpiresAt! : 0

    if (!accessValid && !refreshValid) {
      await SecureStorage.removeItem(SESSION_KEY).catch(() => {})
      return false
    }
    return true
  } catch {
    activeToken = null
    activeExpiresAt = 0
    activeRefreshToken = null
    activeRefreshExpiresAt = 0
    await SecureStorage.removeItem(SESSION_KEY).catch(() => {})
    return false
  }
}

export async function saveNativeSession(
  accessToken: string,
  expiresInSeconds: number,
  refreshToken?: string,
  refreshExpiresInSeconds?: number,
): Promise<void> {
  const now = Date.now()
  const expiresAt = now + Math.max(60, expiresInSeconds) * 1000
  activeToken = accessToken
  activeExpiresAt = expiresAt

  if (refreshToken) {
    activeRefreshToken = refreshToken
    activeRefreshExpiresAt = now + Math.max(60, refreshExpiresInSeconds ?? 30 * 86_400) * 1000
  }

  if (!isNativePlatform()) return
  await ensureStoragePrefix()
  const stored: StoredNativeSession = {
    accessToken,
    expiresAt,
    ...(activeRefreshToken ? { refreshToken: activeRefreshToken, refreshExpiresAt: activeRefreshExpiresAt } : {}),
  }
  await SecureStorage.setItem(SESSION_KEY, JSON.stringify(stored))
}

export async function clearNativeSession(): Promise<void> {
  activeToken = null
  activeExpiresAt = 0
  activeRefreshToken = null
  activeRefreshExpiresAt = 0
  if (!isNativePlatform()) return
  try {
    await ensureStoragePrefix()
    await SecureStorage.removeItem(SESSION_KEY)
  } catch {
    /* ignore missing key or unavailable keystore during teardown */
  }
  try {
    await SocialLogin.logout({ provider: 'google' })
  } catch {
    /* ignore if Credential Manager state was not initialized or offline */
  }
}

/**
 * Single-flight rotating refresh: concurrent requests share the same in-flight call so token rotation
 * never triggers accidental reuse revocation. Transient network/5xx errors keep the stored refresh token intact.
 */
export async function refreshNativeSessionWithOutcome(): Promise<RefreshOutcome> {
  if (!isNativePlatform()) return 'revoked'
  if (refreshInFlight) return refreshInFlight

  const execute = async (): Promise<RefreshOutcome> => {
    let token = getActiveRefreshToken()
    if (!token) {
      await hydrateNativeSession()
      token = getActiveRefreshToken()
    }
    if (!token) return 'revoked'

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer =
      controller !== null ? setTimeout(() => controller.abort(), REFRESH_TIMEOUT_MS) : null

    try {
      const res = await fetch(`${resolveApiBaseUrl({ native: true })}/auth/native/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: token }),
        credentials: 'include',
        ...(controller ? { signal: controller.signal } : {}),
      })
      if (res.status === 401 || res.status === 403) {
        await clearNativeSession()
        return 'revoked'
      }
      if (!res.ok) {
        return 'transient'
      }
      const data = (await res.json()) as Partial<NativeAuthResponse>
      if (typeof data.access_token !== 'string' || !data.access_token) {
        return 'transient'
      }
      await saveNativeSession(
        data.access_token,
        typeof data.expires_in === 'number' ? data.expires_in : 900,
        typeof data.refresh_token === 'string' ? data.refresh_token : token,
        typeof data.refresh_expires_in === 'number' ? data.refresh_expires_in : 30 * 86_400,
      )
      return 'refreshed'
    } catch {
      return 'transient'
    } finally {
      if (timer !== null) clearTimeout(timer)
    }
  }

  const pending = execute().finally(() => {
    if (refreshInFlight === pending) refreshInFlight = null
  })
  refreshInFlight = pending
  return pending
}

export async function refreshNativeSession(): Promise<boolean> {
  return (await refreshNativeSessionWithOutcome()) === 'refreshed'
}

async function ensureNativeGoogleInitialized(): Promise<void> {
  if (socialInitialized) return
  const clientId = getGoogleClientId()
  if (!clientId) {
    throw new Error('VITE_GOOGLE_CLIENT_ID is missing')
  }
  await SocialLogin.initialize({
    google: {
      webClientId: clientId,
      mode: 'online',
      skipAuthOnlyAuthorizationAfterSignIn: true,
    },
  })
  socialInitialized = true
}

function isCancellationError(err: unknown): boolean {
  const code = typeof (err as { code?: unknown })?.code === 'string' ? (err as { code: string }).code : ''
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return /USER_CANCELLED|cancel|dismiss|No credential/i.test(`${code} ${msg}`)
}

export async function signInWithNativeGoogle(): Promise<string> {
  await ensureNativeGoogleInitialized()
  let res
  try {
    res = await SocialLogin.login({
      provider: 'google',
      options: {
        style: 'standard',
        scopes: ['email', 'profile'],
      },
    })
  } catch (err) {
    if (isCancellationError(err)) throw new NativeSignInCancelledError()
    throw err
  }
  if (res.result.responseType !== 'online' || !res.result.idToken) {
    throw new Error('Google sign-in did not return an ID token')
  }
  return res.result.idToken
}

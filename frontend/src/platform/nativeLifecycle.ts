import { App as CapApp, type BackButtonListenerEvent } from '@capacitor/app'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { Query } from '@tanstack/react-query'
import { isNativePlatform } from '../config'

export const AUTH_REVALIDATE_AFTER_MS = 60_000
export const STALE_REFRESH_AFTER_MS = 30_000

export interface AuthSnapshot {
  status: 'loading' | 'anonymous' | 'authenticated' | 'error'
  isAdmin: boolean
  onboardingCompleted: boolean
}

export interface RouteEntry {
  pathname: string
  search: string
}

export interface ActiveSessionGuard {
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  onConfirmLeave: () => void
}

export type BackDecision =
  | { type: 'consume-overlay' }
  | { type: 'confirm-session-leave'; guard: ActiveSessionGuard }
  | { type: 'consume-interceptor' }
  | { type: 'navigate'; to: string; stackTopIndex?: number }
  | { type: 'confirm-exit' }

export interface NativeBridgeCallbacks {
  onBackButton?: (event: BackButtonListenerEvent) => void
  onForeground?: (elapsedMs: number) => void
  onBackground?: () => void
}

interface ExternalLinkPlugin {
  openUrl(options: { url: string }): Promise<{ opened: boolean; reason?: string }>
}

const ExternalLink = registerPlugin<ExternalLinkPlugin>('ExternalLink')

type VisibilityListener = (active: boolean) => void
type OverlayCloser = () => void
type BackInterceptor = () => boolean
type SessionGuardProvider = () => ActiveSessionGuard | null

let nextToken = 1
const visibilityListeners = new Map<number, VisibilityListener>()
const overlayStack: { id: number; close: OverlayCloser }[] = []
const interceptorStack: { id: number; handle: BackInterceptor }[] = []
const sessionGuards = new Map<number, SessionGuardProvider>()

let bridgeGeneration = 0
let bridgeAttached = false
let nativeHandles: PluginListenerHandle[] = []
let currentBridgeCallbacks: NativeBridgeCallbacks = {}
let appCurrentlyActive = true
let backgroundStartedAt: number | null = null

export function resetNativeLifecycleForTests(): void {
  bridgeGeneration += 1
  for (const handle of nativeHandles) {
    void handle.remove().catch(() => {})
  }
  nativeHandles = []
  bridgeAttached = false
  currentBridgeCallbacks = {}
  appCurrentlyActive = true
  backgroundStartedAt = null
  visibilityListeners.clear()
  overlayStack.length = 0
  interceptorStack.length = 0
  sessionGuards.clear()
}

export function subscribeAppVisibility(listener: VisibilityListener): () => void {
  const id = ++nextToken
  visibilityListeners.set(id, listener)
  return () => {
    visibilityListeners.delete(id)
  }
}

export function registerBackOverlay(close: OverlayCloser): () => void {
  const id = ++nextToken
  overlayStack.push({ id, close })
  return () => {
    const idx = overlayStack.findIndex((item) => item.id === id)
    if (idx >= 0) overlayStack.splice(idx, 1)
  }
}

export function registerBackInterceptor(handle: BackInterceptor): () => void {
  const id = ++nextToken
  interceptorStack.push({ id, handle })
  return () => {
    const idx = interceptorStack.findIndex((item) => item.id === id)
    if (idx >= 0) interceptorStack.splice(idx, 1)
  }
}

export function registerActiveSessionGuard(provider: SessionGuardProvider): () => void {
  const id = ++nextToken
  sessionGuards.set(id, provider)
  return () => {
    sessionGuards.delete(id)
  }
}

export function consumeTopOverlay(): boolean {
  const top = overlayStack[overlayStack.length - 1]
  if (!top) return false
  top.close()
  return true
}

export function runBackInterceptors(): boolean {
  for (let i = interceptorStack.length - 1; i >= 0; i -= 1) {
    if (interceptorStack[i].handle()) return true
  }
  return false
}

export function getActiveSessionGuard(): ActiveSessionGuard | null {
  const providers = Array.from(sessionGuards.values())
  for (let i = providers.length - 1; i >= 0; i -= 1) {
    const guard = providers[i]()
    if (guard) return guard
  }
  return null
}

export function hasNativeListenersAttached(): boolean {
  return bridgeAttached
}

export function handleVisibilityTransition(active: boolean, now = Date.now()): void {
  if (active === appCurrentlyActive) return
  appCurrentlyActive = active
  if (!active) {
    if (backgroundStartedAt === null) backgroundStartedAt = now
    for (const listener of visibilityListeners.values()) listener(false)
    currentBridgeCallbacks.onBackground?.()
    return
  }
  const elapsedMs = backgroundStartedAt !== null ? Math.max(0, now - backgroundStartedAt) : 0
  backgroundStartedAt = null
  for (const listener of visibilityListeners.values()) listener(true)
  currentBridgeCallbacks.onForeground?.(elapsedMs)
}

/**
 * Registers @capacitor/app native listeners once per active host, preventing duplicate or leaked
 * listeners when React components re-render or StrictMode remounts.
 */
export function attachNativeAppListeners(callbacks: NativeBridgeCallbacks): () => void {
  currentBridgeCallbacks = callbacks
  if (bridgeAttached || !isNativePlatform()) {
    return () => {
      currentBridgeCallbacks = {}
    }
  }

  bridgeAttached = true
  const gen = ++bridgeGeneration

  const addOne = (promise: Promise<PluginListenerHandle>) => {
    void promise
      .then((handle) => {
        if (gen !== bridgeGeneration) {
          void handle.remove().catch(() => {})
          return
        }
        nativeHandles.push(handle)
      })
      .catch(() => {})
  }

  addOne(
    CapApp.addListener('backButton', (event) => {
      currentBridgeCallbacks.onBackButton?.(event)
    }),
  )
  addOne(
    CapApp.addListener('appStateChange', ({ isActive }) => {
      handleVisibilityTransition(isActive)
    }),
  )
  addOne(
    CapApp.addListener('pause', () => {
      handleVisibilityTransition(false)
    }),
  )
  addOne(
    CapApp.addListener('resume', () => {
      handleVisibilityTransition(true)
    }),
  )

  return () => {
    bridgeGeneration += 1
    for (const handle of nativeHandles) {
      void handle.remove().catch(() => {})
    }
    nativeHandles = []
    bridgeAttached = false
    currentBridgeCallbacks = {}
  }
}

export function normalizePathname(pathname: string): string {
  if (!pathname || pathname === '/') return '/'
  return pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
}

export function formatRoute(entry: RouteEntry): string {
  const pathname = normalizePathname(entry.pathname)
  return `${pathname}${entry.search || ''}`
}

export function isPlayerRoute(pathname: string): boolean {
  const norm = normalizePathname(pathname)
  return /^\/app\/learn\/unit\/[^/]+\/lesson$/.test(norm) || /^\/app\/practice\/[^/]+$/.test(norm)
}

export function isRootRoute(pathname: string, auth: AuthSnapshot): boolean {
  const norm = normalizePathname(pathname)
  if (auth.status === 'authenticated') {
    if (auth.isAdmin) return norm === '/admin'
    if (!auth.onboardingCompleted) return norm === '/onboarding'
    return norm === '/app'
  }
  if (auth.status === 'anonymous' || auth.status === 'error') {
    return norm === '/login' || norm === '/'
  }
  // While auth session is still resolving, keep current top-level shell anchored instead of redirecting mid-load.
  return norm === '/app' || norm === '/admin' || norm === '/onboarding' || norm === '/login' || norm === '/'
}

export function isRouteAllowedForAuth(pathname: string, auth: AuthSnapshot): boolean {
  const norm = normalizePathname(pathname)
  if (norm === '/') return false // Never navigate back to the website landing page on Android.
  if (norm === '/privacy-policy' || norm === '/terms-of-service' || norm === '/unsubscribe') return true

  if (auth.status === 'anonymous' || auth.status === 'error') {
    return norm === '/login'
  }
  if (auth.status === 'authenticated') {
    if (norm === '/login') return false
    if (auth.isAdmin) return norm === '/admin' || norm.startsWith('/admin/')
    if (!auth.onboardingCompleted) return norm === '/onboarding'
    return norm === '/app' || norm.startsWith('/app/')
  }
  return false
}

export function sanitizeBackStack(stack: readonly RouteEntry[], auth: AuthSnapshot): RouteEntry[] {
  const out: RouteEntry[] = []
  for (const item of stack) {
    const norm = normalizePathname(item.pathname)
    if (!isRouteAllowedForAuth(norm, auth)) continue
    const formatted = formatRoute({ pathname: norm, search: item.search })
    const prev = out[out.length - 1]
    if (prev && formatRoute(prev) === formatted) continue
    out.push({ pathname: norm, search: item.search })
  }
  return out
}

export function fallbackParentRoute(pathname: string, search: string, auth: AuthSnapshot): string {
  const norm = normalizePathname(pathname)

  if (norm === '/privacy-policy' || norm === '/terms-of-service' || norm === '/unsubscribe') {
    if (auth.status === 'authenticated') {
      if (auth.isAdmin) return '/admin'
      if (!auth.onboardingCompleted) return '/onboarding'
      return '/app/settings'
    }
    return '/login'
  }

  if (auth.status !== 'authenticated') return '/login'
  if (auth.isAdmin) return '/admin'
  if (!auth.onboardingCompleted) return '/onboarding'

  const lessonMatch = norm.match(/^\/app\/learn\/unit\/([^/]+)\/lesson$/)
  if (lessonMatch) return `/app/learn/unit/${lessonMatch[1]}`
  if (/^\/app\/learn\/unit\/[^/]+$/.test(norm)) return '/app/learn'
  if (/^\/app\/practice\/[^/]+$/.test(norm)) return '/app/practice'
  if (norm === '/app/speaking') {
    const params = new URLSearchParams(search)
    if (params.get('quest')) return '/app/speaking?area=quests'
    if (params.get('character')) return '/app/speaking?area=characters'
    const area = params.get('area') ?? 'map'
    if (area !== 'map') return '/app/speaking?area=map'
    return '/app'
  }
  if (norm.startsWith('/app/')) return '/app'
  return '/app'
}

export function decideAndroidBack({
  stack,
  currentRoute,
  auth,
}: {
  stack: readonly RouteEntry[]
  currentRoute: RouteEntry
  auth: AuthSnapshot
}): BackDecision {
  if (overlayStack.length > 0) {
    return { type: 'consume-overlay' }
  }

  const guard = getActiveSessionGuard()
  if (guard) {
    return { type: 'confirm-session-leave', guard }
  }

  if (interceptorStack.length > 0) {
    for (let i = interceptorStack.length - 1; i >= 0; i -= 1) {
      if (interceptorStack[i].handle()) {
        return { type: 'consume-interceptor' }
      }
    }
  }

  const normCurrent: RouteEntry = {
    pathname: normalizePathname(currentRoute.pathname),
    search: currentRoute.search || '',
  }

  if (isRootRoute(normCurrent.pathname, auth)) {
    return { type: 'confirm-exit' }
  }

  const cleaned = sanitizeBackStack(stack, auth)
  const currentKey = formatRoute(normCurrent)
  let searchEnd = cleaned.length - 1
  if (searchEnd >= 0 && formatRoute(cleaned[searchEnd]) === currentKey) {
    searchEnd -= 1
  }

  for (let i = searchEnd; i >= 0; i -= 1) {
    const candidate = cleaned[i]
    const candidateKey = formatRoute(candidate)
    if (candidateKey === currentKey) continue
    if (isPlayerRoute(candidate.pathname)) continue
    return { type: 'navigate', to: candidateKey, stackTopIndex: i }
  }

  const fallback = fallbackParentRoute(normCurrent.pathname, normCurrent.search, auth)
  if (fallback === currentKey) {
    return { type: 'confirm-exit' }
  }
  return { type: 'navigate', to: fallback }
}

const TRANSIENT_SESSION_QUERY_KEYS = new Set(['unit-questions'])

export function shouldRefreshQueryOnResume(query: Query): boolean {
  const head = String(query.queryKey[0] ?? '')
  if (!head) return false
  if (head === 'speaking' && query.queryKey[1] === 'journal') return true
  if (head === 'practice' && query.queryKey[1] === 'set') return false
  if (TRANSIENT_SESSION_QUERY_KEYS.has(head)) return false
  return query.isStale()
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed, 'https://localhost')
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:'
  } catch {
    return false
  }
}

export function shouldInterceptExternalAnchor(
  anchor: HTMLAnchorElement,
  currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://localhost',
): string | null {
  const href = anchor.getAttribute('href')?.trim()
  if (!href || href.startsWith('#') || href.startsWith('/')) return null
  if (!isSafeExternalUrl(href)) return null
  try {
    const parsed = new URL(href, currentOrigin)
    if (parsed.protocol === 'mailto:') return parsed.href
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.origin !== currentOrigin) {
      return parsed.href
    }
    return null
  } catch {
    return null
  }
}

export async function openExternalUrl(rawUrl: string): Promise<boolean> {
  if (!isSafeExternalUrl(rawUrl)) return false
  if (isNativePlatform() && Capacitor.isPluginAvailable('ExternalLink')) {
    try {
      const res = await ExternalLink.openUrl({ url: rawUrl })
      return res.opened
    } catch {
      return false
    }
  }
  if (typeof window !== 'undefined') {
    window.open(rawUrl, '_blank', 'noopener,noreferrer')
    return true
  }
  return false
}

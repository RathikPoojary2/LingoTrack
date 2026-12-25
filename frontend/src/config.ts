import { Capacitor } from '@capacitor/core'

export const PRODUCTION_BACKEND_URL = 'https://lingotrack-backend-alqd.onrender.com'

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, '')
}

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform()
}

export function resolveApiBaseUrl(options?: {
  native?: boolean
  envApiBaseUrl?: string
}): string {
  const native = options?.native ?? isNativePlatform()
  const raw = (options?.envApiBaseUrl ?? import.meta.env.VITE_API_BASE_URL ?? '').trim()

  if (native) {
    if (/^https?:\/\//i.test(raw)) return stripTrailingSlashes(raw)
    return PRODUCTION_BACKEND_URL
  }

  return stripTrailingSlashes(raw || '/api')
}

export function resolveBackendAssetUrl(
  path: string,
  options?: { native?: boolean; apiBaseUrl?: string },
): string {
  const native = options?.native ?? Capacitor.isNativePlatform()
  const base = options?.apiBaseUrl ?? resolveApiBaseUrl({ native })
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  if (native && normalizedPath.startsWith('/api/')) {
    return `${stripTrailingSlashes(base)}${normalizedPath.slice(4)}`
  }
  if (/^https?:\/\//i.test(base)) {
    return `${stripTrailingSlashes(base)}${normalizedPath}`
  }
  return normalizedPath
}

export function resolveWebSocketUrl(
  url: string,
  options?: { native?: boolean; apiBaseUrl?: string },
): string {
  if (/^wss?:\/\//i.test(url)) return url
  if (url.startsWith('//')) return `wss:${url}`
  const native = options?.native ?? Capacitor.isNativePlatform()
  const base = options?.apiBaseUrl ?? resolveApiBaseUrl({ native })
  const path = url.startsWith('/') ? url : `/${url}`
  if (/^https?:\/\//i.test(base)) {
    const wsBase = stripTrailingSlashes(base).replace(/^http/i, 'ws')
    if (native && path.startsWith('/api/')) return `${wsBase}${path.slice(4)}`
    return `${wsBase}${path}`
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    const wsOrigin = stripTrailingSlashes(window.location.origin).replace(/^http/i, 'ws')
    return `${wsOrigin}${path}`
  }
  return url
}

export function getGoogleClientId(): string {
  return import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
}

/** Build-time configuration. Only public values live here; the app never holds a secret. */
export const IS_NATIVE_PLATFORM: boolean = Capacitor.isNativePlatform()
export const API_BASE_URL: string = resolveApiBaseUrl()
export const GOOGLE_CLIENT_ID: string = getGoogleClientId()

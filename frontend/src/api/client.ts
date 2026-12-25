import { isNativePlatform, resolveApiBaseUrl } from '../config'
import {
  getActiveBearerToken,
  hasUsableRefreshSession,
  refreshNativeSessionWithOutcome,
  shouldProactivelyRefresh,
} from '../auth/nativeSession'

/** Generous enough for Render free-tier cold starts (~45 s) while preventing stalled mobile sockets from hanging forever. */
export const DEFAULT_REQUEST_TIMEOUT_MS = 60_000

/** A failed API call, normalised so screens can show a useful message and decide whether to offer a retry. */
export class ApiError extends Error {
  readonly status: number
  /** Field-level messages from a 422, keyed by field name (last path segment). */
  readonly fields: Record<string, string>
  /** True when the server could not be reached at all (offline, server down, CORS). */
  readonly network: boolean
  readonly retryAfter: number | null

  constructor(
    status: number,
    message: string,
    opts: { fields?: Record<string, string>; network?: boolean; retryAfter?: number | null } = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fields = opts.fields ?? {}
    this.network = opts.network ?? false
    this.retryAfter = opts.retryAfter ?? null
  }

  get isAuth() {
    return this.status === 401
  }
  get isRetryable() {
    return this.network || this.status === 429 || this.status >= 500
  }
}

type Listener = () => void
let unauthorizedListener: Listener | null = null

/** The auth layer registers here so an expired session anywhere sends the learner back to sign in. */
export function onUnauthorized(listener: Listener | null) {
  unauthorizedListener = listener
}

function describe(status: number, body: unknown): { message: string; fields: Record<string, string> } {
  const detail = (body as { detail?: unknown } | null)?.detail
  if (typeof detail === 'string') return { message: detail, fields: {} }
  if (Array.isArray(detail)) {
    const fields: Record<string, string> = {}
    for (const item of detail as { loc?: (string | number)[]; msg?: string }[]) {
      const key = String(item.loc?.[item.loc.length - 1] ?? 'value')
      fields[key] = item.msg ?? 'Invalid value'
    }
    const first = Object.values(fields)[0]
    return { message: first ?? 'Some of the information is not valid.', fields }
  }
  if (status === 429) return { message: 'Too many requests. Please wait a moment.', fields: {} }
  if (status === 502 || status === 503 || status === 504) {
    return { message: 'The server is waking up or temporarily unavailable. Please try again in a moment.', fields: {} }
  }
  if (status >= 500) return { message: 'Something went wrong on our side. Please try again.', fields: {} }
  return { message: 'The request could not be completed.', fields: {} }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  query?: Record<string, string | number | boolean | null | undefined>
  signal?: AbortSignal
  /** Skip the global "session expired" handling (used by the initial /auth/me probe and sign-in). */
  quiet401?: boolean
  /** Do not attempt transparent native token refresh on 401 (used by auth/login/refresh/logout itself). */
  skipAuthRefresh?: boolean
  /** Request timeout in milliseconds; defaults to DEFAULT_REQUEST_TIMEOUT_MS (0 disables). */
  timeoutMs?: number
}

function createAbortBridge(callerSignal?: AbortSignal, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
  const controller = new AbortController()
  let timedOut = false
  const onCallerAbort = () => controller.abort(callerSignal?.reason)
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort(callerSignal.reason)
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true })
  }
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true
          controller.abort(new DOMException('Request timed out', 'TimeoutError'))
        }, timeoutMs)
      : null

  return {
    signal: controller.signal,
    wasTimeout: () => timedOut,
    cleanup: () => {
      if (timer !== null) clearTimeout(timer)
      callerSignal?.removeEventListener('abort', onCallerAbort)
    },
  }
}

async function fetchApi(url: string, init: RequestInit, callerSignal?: AbortSignal, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS): Promise<Response> {
  const bridge = createAbortBridge(callerSignal, timeoutMs)
  try {
    return await fetch(url, { ...init, credentials: 'include', signal: bridge.signal })
  } catch (err) {
    if (bridge.wasTimeout()) {
      throw new ApiError(0, 'The server is taking too long to respond (it may be waking up). Please try again.', { network: true })
    }
    if ((err as Error).name === 'AbortError' || callerSignal?.aborted) throw err
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new ApiError(0, 'You appear to be offline. Check your internet connection and try again.', { network: true })
    }
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.', { network: true })
  } finally {
    bridge.cleanup()
  }
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> | undefined {
  const headers: Record<string, string> = { ...(extra ?? {}) }
  if (isNativePlatform()) {
    const token = getActiveBearerToken()
    if (token) headers.Authorization = `Bearer ${token}`
  }
  return Object.keys(headers).length > 0 ? headers : undefined
}

async function maybeProactivelyRefresh(
  skipAuthRefresh?: boolean,
): Promise<'none' | 'refreshed' | 'transient' | 'revoked'> {
  if (skipAuthRefresh || !isNativePlatform() || !shouldProactivelyRefresh()) return 'none'
  const outcome = await refreshNativeSessionWithOutcome()
  if (outcome === 'transient' && !getActiveBearerToken()) {
    throw new ApiError(0, 'Cannot reach the server to refresh your session. Please try again.', { network: true })
  }
  return outcome
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v))
  }
  const qs = params.toString()
  const url = `${resolveApiBaseUrl()}${path}${qs ? `?${qs}` : ''}`

  const proactive = await maybeProactivelyRefresh(opts.skipAuthRefresh)

  const exec = () =>
    fetchApi(
      url,
      {
        method: opts.method ?? 'GET',
        headers: buildHeaders(opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined),
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      },
      opts.signal,
      opts.timeoutMs,
    )

  let res = await exec()
  if (proactive === 'none' && res.status === 401 && !opts.skipAuthRefresh && isNativePlatform() && hasUsableRefreshSession()) {
    const outcome = await refreshNativeSessionWithOutcome()
    if (outcome === 'refreshed') {
      res = await exec()
    } else if (outcome === 'transient') {
      throw new ApiError(0, 'Cannot reach the server to refresh your session. Please try again.', { network: true })
    }
  } else if (proactive === 'transient' && res.status === 401) {
    throw new ApiError(0, 'Cannot reach the server to refresh your session. Please try again.', { network: true })
  }

  if (res.status === 204) return undefined as T
  let body: unknown
  try {
    body = await res.json()
  } catch {
    body = null
  }
  if (!res.ok) {
    const { message, fields } = describe(res.status, body)
    const retryAfter = Number(res.headers.get('Retry-After'))
    if (res.status === 401 && !opts.quiet401) unauthorizedListener?.()
    throw new ApiError(res.status, message, {
      fields,
      retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
    })
  }
  return body as T
}

/**
 * POSTs JSON and reads a Server-Sent Events reply as it arrives, calling `onEvent(name, data)` for each event. Errors before the stream starts (401,
 * 404, 422, 429...) are normalised exactly like `request`, so the screens treat them the same way. A stream that ends early or breaks throws.
 */
export async function requestEventStream(
  path: string, body: unknown, onEvent: (name: string, data: unknown) => void, signal?: AbortSignal,
): Promise<void> {
  const proactive = await maybeProactivelyRefresh(false)

  const exec = () =>
    fetchApi(
      `${resolveApiBaseUrl()}${path}`,
      {
        method: 'POST',
        headers: buildHeaders({ 'Content-Type': 'application/json', Accept: 'text/event-stream' }),
        body: JSON.stringify(body),
      },
      signal,
    )

  let res = await exec()
  if (proactive === 'none' && res.status === 401 && isNativePlatform() && hasUsableRefreshSession()) {
    const outcome = await refreshNativeSessionWithOutcome()
    if (outcome === 'refreshed') {
      res = await exec()
    } else if (outcome === 'transient') {
      throw new ApiError(0, 'Cannot reach the server to refresh your session. Please try again.', { network: true })
    }
  } else if (proactive === 'transient' && res.status === 401) {
    throw new ApiError(0, 'Cannot reach the server to refresh your session. Please try again.', { network: true })
  }

  if (!res.ok) {
    const failure: unknown = await res.json().catch(() => null)
    const { message, fields } = describe(res.status, failure)
    const retryAfter = Number(res.headers.get('Retry-After'))
    if (res.status === 401) unauthorizedListener?.()
    throw new ApiError(res.status, message, { fields, retryAfter: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null })
  }
  const dispatch = (frame: string) => {
    let name = 'message'
    const data: string[] = []
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) name = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).trim())
    }
    if (data.length === 0) return
    let parsed: unknown
    try { parsed = JSON.parse(data.join('\n')) } catch { return } // a frame that is not JSON is ignored, never shown
    onEvent(name, parsed)
  }
  const reader = res.body?.getReader()
  if (!reader) {
    for (const frame of (await res.text()).split('\n\n')) dispatch(frame)
    return
  }
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let cut = buffer.indexOf('\n\n')
    while (cut >= 0) {
      dispatch(buffer.slice(0, cut))
      buffer = buffer.slice(cut + 2)
      cut = buffer.indexOf('\n\n')
    }
  }
  if (buffer.trim()) dispatch(buffer)
}

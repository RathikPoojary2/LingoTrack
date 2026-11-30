import { API_BASE_URL } from '../config'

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
  if (status >= 500) return { message: 'Something went wrong on our side. Please try again.', fields: {} }
  return { message: 'The request could not be completed.', fields: {} }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH'
  body?: unknown
  query?: Record<string, string | number | boolean | null | undefined>
  signal?: AbortSignal
  /** Skip the global "session expired" handling (used by the initial /auth/me probe and sign-in). */
  quiet401?: boolean
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v))
  }
  const qs = params.toString()
  const url = `${API_BASE_URL}${path}${qs ? `?${qs}` : ''}`

  let res: Response
  try {
    res = await fetch(url, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.', { network: true })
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
  let res: Response
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' }, body: JSON.stringify(body), signal,
    })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.', { network: true })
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

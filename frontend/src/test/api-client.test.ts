import { afterEach, describe, expect, it, vi } from 'vitest'
import { Capacitor } from '@capacitor/core'
import { ApiError, onUnauthorized, request, requestEventStream } from '../api/client'
import {
  PRODUCTION_BACKEND_URL,
  resolveApiBaseUrl,
  resolveBackendAssetUrl,
  resolveWebSocketUrl,
} from '../config'
import { mediaUrl } from '../features/exercises/helpers'

afterEach(() => {
  onUnauthorized(null)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('native vs web endpoint configuration', () => {
  it('preserves /api on web and resolves the Render backend on Capacitor native', () => {
    expect(resolveApiBaseUrl({ native: false, envApiBaseUrl: '' })).toBe('/api')
    expect(resolveApiBaseUrl({ native: false, envApiBaseUrl: '/api/' })).toBe('/api')
    expect(resolveApiBaseUrl({ native: true, envApiBaseUrl: '' })).toBe(PRODUCTION_BACKEND_URL)
    expect(resolveApiBaseUrl({ native: true, envApiBaseUrl: '/api' })).toBe(PRODUCTION_BACKEND_URL)
    expect(resolveApiBaseUrl({ native: true, envApiBaseUrl: 'https://staging.example.com/' })).toBe('https://staging.example.com')
  })

  it('resolves backend assets and WebSocket URLs correctly on native platforms', () => {
    expect(resolveBackendAssetUrl('/media/audio/hallo.mp3', { native: true })).toBe(`${PRODUCTION_BACKEND_URL}/media/audio/hallo.mp3`)
    expect(resolveBackendAssetUrl('/api/media/clip.mp3', { native: true })).toBe(`${PRODUCTION_BACKEND_URL}/media/clip.mp3`)
    expect(resolveWebSocketUrl('wss://generativelanguage.googleapis.com/ws/live', { native: true })).toBe(
      'wss://generativelanguage.googleapis.com/ws/live',
    )
    expect(resolveWebSocketUrl('/ws/speaking', { native: true })).toBe(
      'wss://lingotrack-backend-alqd.onrender.com/ws/speaking',
    )
  })

  it('keeps bundled public assets local while routing backend media to Render on native', () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false)
    expect(mediaUrl('/assets/speaking/characters/hermione-granger-3d.png')).toBe('/assets/speaking/characters/hermione-granger-3d.png')
    expect(mediaUrl('/media/word.mp3')).toBe('/media/word.mp3')
    expect(mediaUrl('relative-without-slash.mp3')).toBeNull()

    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    expect(mediaUrl('/assets/speaking/characters/hermione-granger-3d.png')).toBe('/assets/speaking/characters/hermione-granger-3d.png')
    expect(mediaUrl('/speaking/landmarks/de.svg')).toBe('/speaking/landmarks/de.svg')
    expect(mediaUrl('/media/word.mp3')).toBe(`${PRODUCTION_BACKEND_URL}/media/word.mp3`)
    expect(mediaUrl('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png')
  })
})

describe('API client request and cold-start / error handling', () => {
  it('routes requests to the native backend origin when Capacitor reports native', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetchSpy)

    const out = await request<{ ok: boolean }>('/health', { query: { a: '1', empty: '', skip: undefined } })
    expect(out).toEqual({ ok: true })
    expect(fetchSpy).toHaveBeenCalledWith(
      `${PRODUCTION_BACKEND_URL}/health?a=1`,
      expect.objectContaining({ credentials: 'include', method: 'GET' }),
    )
  })

  it('normalises 422 validation errors, 429 Retry-After, 502/503 cold starts, and 204 responses', async () => {
    const onAuth = vi.fn()
    onUnauthorized(onAuth)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ detail: [{ loc: ['body', 'daily_goal_xp'], msg: 'Must be >= 10' }] }), { status: 422 }),
      ),
    )
    await expect(request('/settings/preferences', { method: 'PUT', body: { daily_goal_xp: 5 } })).rejects.toMatchObject({
      status: 422,
      message: 'Must be >= 10',
      fields: { daily_goal_xp: 'Must be >= 10' },
      isRetryable: false,
    })

    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Bad Gateway</html>', { status: 502 })))
    await expect(request('/dashboard')).rejects.toMatchObject({
      status: 502,
      isRetryable: true,
      message: expect.stringMatching(/waking up|unavailable/i),
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ detail: 'Rate limit' }), { status: 429, headers: { 'Retry-After': '12' } })),
    )
    await expect(request('/assistant/ask')).rejects.toMatchObject({ status: 429, retryAfter: 12, isRetryable: true })

    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
    await expect(request('/auth/logout', { method: 'POST' })).resolves.toBeUndefined()

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: 'Expired' }), { status: 401 })))
    await expect(request('/auth/me', { quiet401: true })).rejects.toMatchObject({ status: 401, isAuth: true })
    expect(onAuth).not.toHaveBeenCalled()
    await expect(request('/dashboard')).rejects.toMatchObject({ status: 401 })
    expect(onAuth).toHaveBeenCalledTimes(1)
  })

  it('distinguishes offline devices and request timeouts as retryable network ApiErrors', async () => {
    const origOnline = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine')
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    await expect(request('/dashboard')).rejects.toMatchObject({
      network: true,
      isRetryable: true,
      message: expect.stringMatching(/offline/i),
    })
    if (origOnline) Object.defineProperty(navigator, 'onLine', origOnline)

    vi.stubGlobal(
      'fetch',
      vi.fn((_url, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
        }),
      ),
    )
    await expect(request('/ready', { timeoutMs: 20 })).rejects.toBeInstanceOf(ApiError)
  })

  it('parses SSE events and forwards native URLs in requestEventStream', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    const fetchSpy = vi.fn(async () =>
      new Response('event: agent\ndata: {"agent":"analyst","status":"done"}\n\nevent: ignored\ndata: not-json\n\n', {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    )
    vi.stubGlobal('fetch', fetchSpy)

    const seen: { name: string; data: unknown }[] = []
    await requestEventStream('/speaking/review', { turns: [] }, (name, data) => seen.push({ name, data }))
    expect(seen).toEqual([{ name: 'agent', data: { agent: 'analyst', status: 'done' } }])
    expect(fetchSpy).toHaveBeenCalledWith(
      `${PRODUCTION_BACKEND_URL}/speaking/review`,
      expect.objectContaining({ credentials: 'include', method: 'POST' }),
    )
  })
})

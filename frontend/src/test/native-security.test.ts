import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Capacitor } from '@capacitor/core'
import { onUnauthorized, request } from '../api/client'
import {
  clearNativeSession,
  getActiveBearerToken,
  getActiveRefreshToken,
  hasUsableRefreshSession,
  refreshNativeSessionWithOutcome,
  resetNativeSessionForTests,
  saveNativeSession,
} from '../auth/nativeSession'
import { LiveSession } from '../features/speaking/liveSession'
import { clearJournalSubmissions, submitJournalOnce } from '../features/speaking/journalStore'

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

beforeEach(() => {
  mockKeystore.clear()
  resetNativeSessionForTests()
  clearJournalSubmissions()
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
})

afterEach(() => {
  onUnauthorized(null)
  resetNativeSessionForTests()
  clearJournalSubmissions()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('native single-flight refresh & token rotation', () => {
  it('collapses concurrent 401 responses into a single rotating refresh call and retries cleanly', async () => {
    await saveNativeSession('expired-access', 60, 'rt-initial-1', 30 * 86400)
    // Expire access token immediately by clearing or advancing beyond expiry; use 401 fallback path.
    let refreshCount = 0
    const seenAuthHeaders: string[] = []

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'https://lingotrack-backend-alqd.onrender.com')
      if (url.pathname === '/auth/native/refresh') {
        refreshCount += 1
        return new Response(
          JSON.stringify({
            access_token: 'rotated-access-2',
            token_type: 'bearer',
            expires_in: 900,
            refresh_token: 'rt-rotated-2',
            refresh_expires_in: 30 * 86400,
          }),
          { status: 200 },
        )
      }
      const headers = (init?.headers ?? {}) as Record<string, string>
      const auth = headers.Authorization ?? ''
      seenAuthHeaders.push(auth)
      if (auth !== 'Bearer rotated-access-2') {
        return new Response(JSON.stringify({ detail: 'Expired' }), { status: 401 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const results = await Promise.all([
      request<{ ok: boolean }>('/dashboard'),
      request<{ ok: boolean }>('/progress'),
      request<{ ok: boolean }>('/achievements'),
      request<{ ok: boolean }>('/settings'),
    ])

    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }, { ok: true }])
    expect(refreshCount).toBe(1)
    expect(getActiveBearerToken()).toBe('rotated-access-2')
    expect(getActiveRefreshToken()).toBe('rt-rotated-2')
    expect(seenAuthHeaders.filter((h) => h === 'Bearer rotated-access-2').length).toBeGreaterThanOrEqual(4)
  })

  it('preserves refresh token across transient 503 outages but clears Keystore on 401 revocation', async () => {
    await saveNativeSession('tok-1', 900, 'rt-1', 30 * 86400)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: 'Down' }), { status: 503 })))

    expect(await refreshNativeSessionWithOutcome()).toBe('transient')
    expect(hasUsableRefreshSession()).toBe(true)

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: 'Revoked' }), { status: 401 })))
    expect(await refreshNativeSessionWithOutcome()).toBe('revoked')
    expect(hasUsableRefreshSession()).toBe(false)
    expect(mockKeystore.get('session')).toBeUndefined()
    await clearNativeSession()
  })

  it('handles lost refresh responses over interrupted networks fail-closed without infinite retry loops', async () => {
    await saveNativeSession('expired-tok', 1, 'rt-lost-response', 30 * 86400)
    const onAuth = vi.fn()
    onUnauthorized(onAuth)
    let calls = 0

    // Simulate 1st attempt rotating server-side before response was dropped on mobile network,
    // followed by 2nd attempt hitting 401 reuse detection cleanly once connection returns.
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'https://lingotrack-backend-alqd.onrender.com')
      if (url.pathname === '/auth/native/refresh') {
        calls += 1
        if (calls === 1) throw new TypeError('Network connection lost')
        return new Response(JSON.stringify({ detail: 'Session revoked; please sign in again' }), { status: 401 })
      }
      return new Response(JSON.stringify({ detail: 'Expired' }), { status: 401 })
    }))

    // 1st API call triggers proactive/401 refresh -> network drops -> fails cleanly without wiping Keystore prematurely or looping.
    await expect(request('/dashboard')).rejects.toMatchObject({ network: true })
    expect(calls).toBe(1)
    expect(hasUsableRefreshSession()).toBe(true)
    expect(onAuth).not.toHaveBeenCalled()

    // 2nd attempt after connectivity returns replays old refresh token -> server revokes family (401) -> wipes Keystore & notifies UI.
    await expect(request('/dashboard')).rejects.toMatchObject({ status: 401 })
    expect(calls).toBe(2)
    expect(hasUsableRefreshSession()).toBe(false)
    expect(onAuth).toHaveBeenCalledTimes(1)
  })
})

describe('WebSocket transport & journal idempotency safeguards', () => {
  it('refuses unencrypted non-localhost WebSocket URLs to protect ephemeral Live tokens', () => {
    const errors: string[] = []
    const createSocket = vi.fn()
    const session = new LiveSession(
      {
        token: 'ephem-1',
        websocket_url: 'ws://insecure.example.com/ws/live',
        model: 'models/gemini-3.8-live',
        setup_message: {},
        scenario: { id: 'free', title: 'Free', description: '' },
        audio: { input: 'audio/pcm;rate=16000', output: 'audio/pcm;rate=24000' },
        expires_at: new Date().toISOString(),
        new_session_expires_at: new Date().toISOString(),
      },
      {
        onStatus: () => {},
        onCaption: () => {},
        onError: (msg) => errors.push(msg),
      },
      { createSocket },
    )
    session.start()
    expect(createSocket).not.toHaveBeenCalled()
    expect(errors[0]).toMatch(/Insecure speaking connection refused/i)
  })

  it('deduplicates concurrent journal submissions sharing the same client_session_id', async () => {
    const submitFn = vi.fn(async () => ({
      id: 'entry-1',
      client_session_id: 'cid-1',
      language_code: 'de',
      language_name: 'German',
      level: 'A1' as const,
      scenario: 'free' as const,
      mode: 'free' as const,
      character_id: null,
      quest_id: null,
      duration_seconds: 12,
      learner_turns: 1,
      turns: [],
      status: 'processing' as const,
      agent_states: null,
      feedback: null,
      error_message: null,
      finished_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }))

    const [a, b] = await Promise.all([
      submitJournalOnce('cid-1', submitFn),
      submitJournalOnce('cid-1', submitFn),
    ])
    expect(submitFn).toHaveBeenCalledTimes(1)
    expect(a.id).toBe('entry-1')
    expect(b.id).toBe('entry-1')
  })
})

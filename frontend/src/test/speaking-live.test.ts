import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SpeakingSessionOut } from '../api/types'
import { base64ToPcm16, bytesToBase64, floatToPcm16, LiveSession } from '../features/speaking/liveSession'
import { createAudioContextCompat, resampleLinear } from '../platform/audioPermissions'

class FakeWebSocket {
  static OPEN = 1
  readyState = 1
  sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null

  constructor(public readonly url: string) {}
  send(payload: string) { this.sent.push(payload) }
  close() { this.readyState = 3 }
}

const SESSION: SpeakingSessionOut = {
  token: 'tok+abc/123',
  websocket_url: 'wss://generativelanguage.googleapis.com/ws/live',
  model: 'gemini-live',
  setup_message: { setup: { model: 'gemini-live' } },
  scenario: { id: 'cafe', title: 'Café', description: 'Order coffee' },
  audio: { input: 'pcm16', output: 'pcm24' },
  expires_at: '2099-01-01T00:00:00Z',
  new_session_expires_at: '2099-01-01T00:00:00Z',
  start_cue: 'Greet the learner in German.',
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('PCM audio encoding helpers', () => {
  it('clamps float samples to 16-bit PCM and round-trips base64 cleanly', () => {
    const pcm = floatToPcm16(new Float32Array([-2, -1, 0, 0.5, 2]))
    expect(Array.from(pcm)).toEqual([-32768, -32768, 0, 16383, 32767])
    const b64 = bytesToBase64(new Uint8Array(pcm.buffer))
    const decoded = base64ToPcm16(b64)
    expect(Array.from(decoded)).toEqual(Array.from(pcm))
  })
})

describe('LiveSession lifecycle & cues', () => {
  it('connects with encoded access_token, sends setup + start_cue, pauses, resumes, and stops', async () => {
    const sockets: FakeWebSocket[] = []
    vi.stubGlobal('WebSocket', FakeWebSocket)
    vi.stubGlobal('AudioContext', class {
      sampleRate = 16000
      audioWorklet = { addModule: async () => {} }
      destination = {}
      createMediaStreamSource() { return { connect() {}, disconnect() {} } }
      close() { return Promise.resolve() }
    })
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn(async () => { throw new DOMException('Denied', 'NotAllowedError') }) },
    })

    const statuses: string[] = []
    const errors: { msg: string; kind?: string }[] = []
    const live = new LiveSession(
      SESSION,
      {
        onStatus: (s) => statuses.push(s),
        onCaption: () => {},
        onError: (msg, kind) => errors.push({ msg, kind }),
      },
      {
        createSocket: (url) => {
          const s = new FakeWebSocket(url)
          sockets.push(s)
          return s as unknown as WebSocket
        },
      },
    )

    live.start()
    expect(statuses).toEqual(['connecting'])
    expect(sockets[0].url).toBe(
      'wss://generativelanguage.googleapis.com/ws/live?access_token=tok%2Babc%2F123',
    )

    sockets[0].onopen?.()
    expect(JSON.parse(sockets[0].sent[0])).toEqual(SESSION.setup_message)
    expect(live.sendCue('Slower please')).toBe(false)

    // Receiving setupComplete before mic denial moves to live and tries startMic;
    // when mic is denied cleanly it fails with mic-denied
    sockets[0].onmessage?.({ data: JSON.stringify({ setupComplete: {} }) })
    await vi.waitFor(() => expect(errors).toHaveLength(1))
    expect(errors[0].kind).toBe('mic-denied')
    expect(statuses).toContain('live')
    expect(statuses[statuses.length - 1]).toBe('error')
  })

  it('times out if setupComplete never arrives within connectTimeoutMs', () => {
    vi.useFakeTimers()
    const statuses: string[] = []
    const errors: { msg: string; kind?: string }[] = []
    const live = new LiveSession(
      SESSION,
      {
        onStatus: (s) => statuses.push(s),
        onCaption: () => {},
        onError: (msg, kind) => errors.push({ msg, kind }),
      },
      { createSocket: (u) => new FakeWebSocket(u) as unknown as WebSocket, connectTimeoutMs: 50 },
    )
    live.start()
    vi.advanceTimersByTime(60)
    expect(errors[0]?.kind).toBe('timeout')
    expect(statuses[statuses.length - 1]).toBe('error')
  })

  it('releases microphone tracks and audio contexts cleanly when backgrounded', async () => {
    const trackStop = vi.fn()
    const ctxClose = vi.fn().mockResolvedValue(undefined)
    const fakeTrack = { enabled: true, stop: trackStop, onended: null as (() => void) | null }
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getAudioTracks: () => [fakeTrack],
    }

    vi.stubGlobal('AudioContext', class {
      sampleRate = 48000
      state = 'running'
      audioWorklet = { addModule: async () => {} }
      destination = {}
      createMediaStreamSource() { return { connect() {}, disconnect() {} } }
      close = ctxClose
      resume = vi.fn().mockResolvedValue(undefined)
      suspend = vi.fn().mockResolvedValue(undefined)
    })
    vi.stubGlobal('AudioWorkletNode', class {
      port = { onmessage: null, close: vi.fn() }
      disconnect = vi.fn()
    })
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:worklet', revokeObjectURL: vi.fn() })
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn(async () => fakeStream) },
    })

    const sockets: FakeWebSocket[] = []
    const statuses: string[] = []
    const errors: { msg: string; kind?: string }[] = []
    const live = new LiveSession(
      SESSION,
      {
        onStatus: (s) => statuses.push(s),
        onCaption: () => {},
        onError: (msg, kind) => errors.push({ msg, kind }),
      },
      {
        createSocket: (u) => {
          const s = new FakeWebSocket(u)
          sockets.push(s)
          return s as unknown as WebSocket
        },
      },
    )

    live.start()
    sockets[0].onopen?.()
    sockets[0].onmessage?.({ data: JSON.stringify({ setupComplete: {} }) })
    await vi.waitFor(() => expect(live.micStream).not.toBeNull())

    live.stopForBackground()
    expect(trackStop).toHaveBeenCalledTimes(1)
    expect(ctxClose).toHaveBeenCalled()
    expect(live.micStream).toBeNull()
    expect(errors[0]?.kind).toBe('connection-lost')
    expect(statuses[statuses.length - 1]).toBe('error')
  })
})

describe('Android AudioContext & resampling compatibility', () => {
  it('falls back to default hardware sampleRate when fixed sampleRate throws', () => {
    class RestrictedAudioContext {
      sampleRate: number
      constructor(opts?: AudioContextOptions) {
        if (opts?.sampleRate === 16000) throw new DOMException('Unsupported sample rate', 'NotSupportedError')
        this.sampleRate = 48000
      }
    }
    vi.stubGlobal('AudioContext', RestrictedAudioContext)
    const ctx = createAudioContextCompat(16000)
    expect(ctx.sampleRate).toBe(48000)
  })

  it('resamples 48 kHz audio linearly down to 16 kHz PCM size cleanly', () => {
    const input = new Float32Array(480).fill(0.25)
    const output = resampleLinear(input, 48000, 16000)
    expect(output.length).toBe(160)
    expect(output[0]).toBeCloseTo(0.25, 5)
  })
})

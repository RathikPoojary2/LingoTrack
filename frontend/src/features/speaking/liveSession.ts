import type { SpeakingSessionOut } from '../../api/types'
import { resolveWebSocketUrl } from '../../config'
import { createAudioContextCompat, resampleLinear, resumeAudioContext } from '../../platform/audioPermissions'

/**
 * Browser client for a Gemini Live speaking session. It only ever holds the one-use token issued by the backend
 * (POST /speaking/session); the permanent Gemini key never reaches the browser. The token already locks the model and
 * the instructions server-side, so this client cannot change them.
 *
 * Audio in: 16 kHz mono 16-bit PCM from the microphone (automatically resampled if device hardware uses 44.1/48 kHz).
 * Audio out: 24 kHz mono 16-bit PCM, played gap-free.
 */
export type LiveStatus = 'connecting' | 'live' | 'paused' | 'ended' | 'error'
/** Why a session failed, so the page can offer the right next step (allow the microphone, reconnect, try later). */
export type LiveErrorKind = 'mic-denied' | 'mic-permanent' | 'no-mic' | 'timeout' | 'connection-lost' | 'failed'
export type Speaker = 'you' | 'waiter'

export interface LiveCallbacks {
  onStatus: (status: LiveStatus) => void
  /** Streaming caption text. `done` marks the end of that speaker's turn. */
  onCaption: (speaker: Speaker, text: string, done: boolean) => void
  onError: (message: string, kind?: LiveErrorKind) => void
  /** The learner's microphone is picking up speech. */
  onLevel?: (speaking: boolean) => void
  /** The partner's audio is playing. */
  onSpeaking?: (speaking: boolean) => void
}

export function floatToPcm16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length)
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]))
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return out
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(bin)
}

export function base64ToPcm16(b64: string): Int16Array {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2))
}

const WORKLET = `
class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = []; this.len = 0 }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch) {
      this.buf.push(new Float32Array(ch)); this.len += ch.length
      if (this.len >= 2048) {
        const out = new Float32Array(this.len); let o = 0
        for (const b of this.buf) { out.set(b, o); o += b.length }
        this.port.postMessage(out, [out.buffer]); this.buf = []; this.len = 0
      }
    }
    return true
  }
}
registerProcessor('capture', Capture)
`

export interface LiveDeps {
  createSocket?: (url: string) => WebSocket
  /** How long to wait for Google to confirm the session before giving up (default 15 s). */
  connectTimeoutMs?: number
}

export class LiveSession {
  private ws: WebSocket | null = null
  private micCtx: AudioContext | null = null
  private outCtx: AudioContext | null = null
  private stream: MediaStream | null = null
  private node: AudioWorkletNode | null = null
  private legacyProcessor: ScriptProcessorNode | null = null
  private micSource: MediaStreamAudioSourceNode | null = null
  private nextPlay = 0
  private sources = new Set<AudioBufferSourceNode>()
  private closed = false
  private ready = false
  private paused = false
  private speakerMuted = false
  private outGain: GainNode | null = null
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly info: SpeakingSessionOut,
    private readonly cb: LiveCallbacks,
    private readonly deps: LiveDeps = {},
  ) {}

  /** The live microphone stream once capture has started (for the waveform); null before that and after the session ends. */
  get micStream(): MediaStream | null {
    return this.stream
  }

  /** Creates and resumes the output AudioContext during a user gesture so Android WebView playback never stays suspended. */
  prewarmPlayback() {
    if (this.closed) return
    try {
      this.outCtx ??= createAudioContextCompat(24000)
      void resumeAudioContext(this.outCtx)
    } catch {
      /* AudioContext unavailable in test or restricted environment */
    }
  }

  /** Opens the socket. Microphone capture starts once Google confirms the session setup. */
  start() {
    this.cb.onStatus('connecting')
    if (!this.info.token) {
      this.fail('Speaking session token was missing.', 'failed')
      return
    }
    const baseWs = resolveWebSocketUrl(this.info.websocket_url)
    let isSecureOrLocal = baseWs.startsWith('wss://')
    if (!isSecureOrLocal && baseWs.startsWith('ws://')) {
      try {
        const parsed = new URL(baseWs)
        isSecureOrLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
      } catch {
        isSecureOrLocal = false
      }
    }
    if (!isSecureOrLocal) {
      this.fail('Insecure speaking connection refused.', 'failed')
      return
    }
    const url = `${baseWs}${baseWs.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(this.info.token)}`
    const ws = this.deps.createSocket ? this.deps.createSocket(url) : new WebSocket(url)
    this.ws = ws
    this.timer = setTimeout(() => {
      if (!this.ready) this.fail('The speaking service did not answer in time. Please try again.', 'timeout')
    }, this.deps.connectTimeoutMs ?? 15000)
    ws.onopen = () => ws.send(JSON.stringify(this.info.setup_message))
    ws.onmessage = (ev) => void this.handle(ev.data)
    ws.onerror = () => this.fail('The connection to the speaking service failed.', 'failed')
    ws.onclose = () => {
      if (this.closed) return
      // A close we did not ask for is a lost connection, not a normal end: the learner is offered a reconnect.
      if (this.ready) this.fail('The connection was lost. You can reconnect and carry on.', 'connection-lost')
      else this.fail('The speaking service closed the connection. Please try again.', 'failed')
    }
  }

  /** Stops sending the microphone and silences the tutor, keeping the connection open. */
  pause() {
    if (this.closed || !this.ready || this.paused) return
    this.paused = true
    this.stream?.getAudioTracks().forEach((t) => { t.enabled = false })
    this.stopPlayback()
    void this.outCtx?.suspend().catch(() => {})
    this.cb.onLevel?.(false)
    this.cb.onStatus('paused')
  }

  /**
   * Sends one short text turn into the running Live session: a request such as "speak more slowly" or "translate your last sentence".
   * The model answers it with its own voice, like anything the learner says. Returns false (and sends nothing) unless the session is
   * really live, so the controls that use it can never pretend to work on a connection that is not there.
   */
  sendCue(text: string): boolean {
    if (this.closed || !this.ready || this.paused || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    this.send({ realtimeInput: { text: text.slice(0, 400) } })
    return true
  }

  /** Mutes or unmutes the tutor's voice on this device only. The session, the microphone and the transcript are unaffected. */
  setSpeakerMuted(muted: boolean) {
    this.speakerMuted = muted
    if (this.outGain) this.outGain.gain.value = muted ? 0 : 1
  }

  resume() {
    if (this.closed || !this.paused) return
    this.paused = false
    this.stream?.getAudioTracks().forEach((t) => { t.enabled = true })
    void resumeAudioContext(this.outCtx)
    void resumeAudioContext(this.micCtx)
    this.cb.onStatus('live')
  }

  stop() {
    if (this.closed) return
    this.cleanup()
    this.cb.onStatus('ended')
  }

  /** Immediately stops mic tracks, WebSocket, and audio contexts when the app is backgrounded while keeping transcript recovery available. */
  stopForBackground(reason = 'Speaking stopped while the app was in the background. Tap Reconnect when you are ready.') {
    if (this.closed) return
    if (!this.ready) {
      this.cleanup()
      this.cb.onStatus('ended')
      return
    }
    this.fail(reason, 'connection-lost')
  }

  private fail(message: string, kind: LiveErrorKind = 'failed') {
    if (this.closed) return
    this.cleanup()
    this.cb.onError(message, kind)
    this.cb.onStatus('error')
  }

  private cleanup() {
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    try { this.ws?.close() } catch { /* already closed */ }
    this.node?.port.close?.()
    this.node?.disconnect()
    this.legacyProcessor?.disconnect()
    this.micSource?.disconnect()
    this.stream?.getTracks().forEach((t) => {
      t.onended = null
      t.stop()
    })
    this.sources.forEach((s) => { try { s.stop() } catch { /* ended */ } })
    this.sources.clear()
    void this.micCtx?.close().catch(() => {})
    void this.outCtx?.close().catch(() => {})
    this.node = null
    this.legacyProcessor = null
    this.micSource = null
    this.stream = null
    this.micCtx = null
    this.outCtx = null
    this.outGain = null
    this.cb.onLevel?.(false)
    this.cb.onSpeaking?.(false)
  }

  private async handle(data: unknown) {
    let text: string
    try {
      text = typeof data === 'string' ? data : data instanceof Blob ? await data.text() : new TextDecoder().decode(data as ArrayBuffer)
    } catch {
      return
    }
    let msg: Record<string, unknown>
    try { msg = JSON.parse(text) as Record<string, unknown> } catch { return }

    if ('setupComplete' in msg) {
      this.ready = true
      if (this.timer) clearTimeout(this.timer)
      this.timer = null
      this.cb.onStatus('live')
      await this.startMic()
      if (this.closed) return
      // Gives the tutor its cue to open the conversation. The server writes it for the chosen language (never a bare English
      // "Hello", which would nudge the model towards English).
      this.send({ realtimeInput: { text: this.info.start_cue ?? 'Begin the conversation now.' } })
      return
    }
    const content = msg.serverContent as Record<string, unknown> | undefined
    if (!content) return

    if (content.interrupted) this.stopPlayback()
    const parts = ((content.modelTurn as { parts?: { inlineData?: { data: string } }[] } | undefined)?.parts) ?? []
    for (const part of parts) if (part.inlineData?.data) this.play(base64ToPcm16(part.inlineData.data))
    const inTx = (content.inputTranscription as { text?: string } | undefined)?.text
    const outTx = (content.outputTranscription as { text?: string } | undefined)?.text
    if (inTx) this.cb.onCaption('you', inTx, false)
    if (outTx) this.cb.onCaption('waiter', outTx, false)
    if (content.turnComplete) {
      this.cb.onCaption('waiter', '', true)
      this.cb.onCaption('you', '', true)
    }
  }

  private send(obj: unknown) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj))
  }

  private pushAudioFrame(chunk: Float32Array, sampleRate: number) {
    if (this.closed || this.paused) return
    const resampled = sampleRate === 16000 ? chunk : resampleLinear(chunk, sampleRate, 16000)
    const pcm = floatToPcm16(resampled)
    let peak = 0
    for (let i = 0; i < pcm.length; i += 16) peak = Math.max(peak, Math.abs(pcm[i]))
    this.cb.onLevel?.(peak > 2500)
    this.send({
      realtimeInput: { audio: { data: bytesToBase64(new Uint8Array(pcm.buffer)), mimeType: 'audio/pcm;rate=16000' } },
    })
  }

  private async startMic() {
    let url: string | null = null
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
      if (this.closed) {
        this.stream.getTracks().forEach((t) => t.stop())
        this.stream = null
        return
      }
      for (const track of this.stream.getAudioTracks()) {
        track.onended = () => {
          if (!this.closed) this.fail('Microphone access was interrupted or revoked.', 'mic-denied')
        }
      }
      const ctx = createAudioContextCompat(16000)
      this.micCtx = ctx
      await resumeAudioContext(ctx)
      const source = ctx.createMediaStreamSource(this.stream)
      this.micSource = source

      if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
        try {
          url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }))
          await ctx.audioWorklet.addModule(url)
          URL.revokeObjectURL(url)
          url = null
          if (this.closed) return
          this.node = new AudioWorkletNode(ctx, 'capture')
          this.node.port.onmessage = (e: MessageEvent<Float32Array>) => this.pushAudioFrame(e.data, ctx.sampleRate)
          source.connect(this.node)
          return
        } catch {
          if (url) {
            URL.revokeObjectURL(url)
            url = null
          }
          if (this.closed) return
        }
      }

      // Fallback for WebViews where AudioWorklet blob modules are restricted.
      if (typeof ctx.createScriptProcessor === 'function') {
        const proc = ctx.createScriptProcessor(2048, 1, 1)
        this.legacyProcessor = proc
        proc.onaudioprocess = (ev) => this.pushAudioFrame(new Float32Array(ev.inputBuffer.getChannelData(0)), ctx.sampleRate)
        source.connect(proc)
        proc.connect(ctx.destination)
        return
      }

      throw new Error('Audio capture is not supported on this device')
    } catch (err) {
      if (url) URL.revokeObjectURL(url)
      const denied = err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError')
      this.fail(
        denied ? 'Microphone access was blocked. Allow the microphone in your browser and try again.' : 'No microphone could be started on this device.',
        denied ? 'mic-denied' : 'no-mic',
      )
    }
  }

  private play(pcm: Int16Array) {
    if (this.closed || this.paused) return
    this.outCtx ??= createAudioContextCompat(24000)
    const ctx = this.outCtx
    void resumeAudioContext(ctx)
    const buffer = ctx.createBuffer(1, pcm.length, 24000)
    const ch = buffer.getChannelData(0)
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000
    const src = ctx.createBufferSource()
    src.buffer = buffer
    if (!this.outGain) {
      this.outGain = ctx.createGain()
      this.outGain.gain.value = this.speakerMuted ? 0 : 1
      this.outGain.connect(ctx.destination)
    }
    src.connect(this.outGain)
    this.nextPlay = Math.max(ctx.currentTime, this.nextPlay)
    src.start(this.nextPlay)
    this.nextPlay += buffer.duration
    this.sources.add(src)
    this.cb.onSpeaking?.(true)
    src.onended = () => {
      this.sources.delete(src)
      if (this.sources.size === 0) this.cb.onSpeaking?.(false)
    }
  }

  private stopPlayback() {
    this.sources.forEach((s) => { try { s.stop() } catch { /* ended */ } })
    this.sources.clear()
    this.nextPlay = 0
    this.cb.onSpeaking?.(false)
  }
}

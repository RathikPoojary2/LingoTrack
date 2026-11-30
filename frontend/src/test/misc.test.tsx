import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { I18nProvider, useI18n } from '../i18n/i18n'
import { LanguagePicker } from '../features/onboarding/LanguagePicker'
import { LiveSession, base64ToPcm16, bytesToBase64, floatToPcm16 } from '../features/speaking/liveSession'
import type { LanguageOut, SpeakingSessionOut } from '../api/types'
import { mockApi, renderApp } from './utils'
import { render } from '@testing-library/react'

afterEach(() => vi.unstubAllGlobals())
beforeEach(() => localStorage.clear())

function Label() {
  const { t, status } = useI18n()
  return <p data-status={status}>{t('nav.dashboard')} / {t('status.mastered')}</p>
}

describe('interface translation', () => {
  it('shows the translated catalog strings and caches them', async () => {
    const { calls } = mockApi({
      'POST /translations': () => ({ json: { language: 'de', version: 'v1', status: 'complete', translations: { 'nav.dashboard': 'Übersicht', 'status.mastered': 'Gemeistert' }, fallback_keys: [] } }),
    })
    const { unmount } = render(<I18nProvider language="de"><Label /></I18nProvider>)
    expect(await screen.findByText('Übersicht / Gemeistert')).toBeInTheDocument()
    expect(calls[0].body).toEqual({ language: 'de' }) // asks for the whole catalog by language, never sends text
    unmount()
    render(<I18nProvider language="de"><Label /></I18nProvider>)
    expect(await screen.findByText('Übersicht / Gemeistert')).toBeInTheDocument()
    expect(calls).toHaveLength(1) // second visit used the cache, no new API call
  })

  it('falls back to English for a language without a frontend catalog when the translation service fails', async () => {
    mockApi({ 'POST /translations': () => ({ status: 503, json: { detail: 'down' } }) })
    render(<I18nProvider language="ta"><Label /></I18nProvider>)
    expect(await screen.findByText('Dashboard / Mastered')).toBeInTheDocument()
  })

  it('does not call the API for English', () => {
    const { calls } = mockApi({})
    render(<I18nProvider language="en"><Label /></I18nProvider>)
    expect(screen.getByText('Dashboard / Mastered')).toBeInTheDocument()
    expect(calls).toHaveLength(0)
  })
})

describe('language picker', () => {
  const lang = (code: string, name: string): LanguageOut => ({ code, name, native_name: name, flag: null, interface_sentence: null, is_interface_language: true, is_learning_language: true })
  const list = [lang('en', 'English'), lang('de', 'German'), lang('hi', 'Hindi')]

  function Harness() {
    const [i, setI] = useState<string | null>('en')
    const [l, setL] = useState<string | null>(null)
    return <LanguagePicker languages={list} interfaceCode={i} learningCode={l} onInterface={setI} onLearning={setL} />
  }

  it('disables the language chosen on the other side', async () => {
    renderApp(<Harness />)
    const learning = screen.getByRole('radiogroup', { name: 'Learning language' })
    expect(learning.querySelector('button[disabled]')?.textContent).toMatch(/English/)
    await userEvent.click(screen.getAllByRole('radio', { name: /German/ })[1])
    const iface = screen.getByRole('radiogroup', { name: 'Interface language' })
    expect(iface.querySelector('button[disabled]')?.textContent).toMatch(/German/)
  })
})

describe('speaking client', () => {
  class FakeSocket {
    static OPEN = 1
    readyState = 1
    sent: string[] = []
    onopen: (() => void) | null = null
    onmessage: ((e: { data: unknown }) => void) | null = null
    onerror: (() => void) | null = null
    onclose: (() => void) | null = null
    constructor(public url: string) {}
    send(data: string) { this.sent.push(data) }
    close() { this.readyState = 3 }
  }
  const info = {
    token: 'auth_tokens/abc', websocket_url: 'wss://example.test/ws', model: 'models/x', setup_message: { setup: { model: 'models/x' } },
    scenario: { id: 'restaurant', title: 'At the restaurant', description: '' }, audio: { input: 'audio/pcm;rate=16000', output: 'audio/pcm;rate=24000' },
    expires_at: '', new_session_expires_at: '',
  } as SpeakingSessionOut

  beforeEach(() => vi.stubGlobal('WebSocket', FakeSocket))

  it('connects with the one-use token, sends the locked setup and shows captions', () => {
    const socket = { current: null as FakeSocket | null }
    const captions: [string, string, boolean][] = []
    const status: string[] = []
    const live = new LiveSession(info, { onStatus: (s) => status.push(s), onCaption: (a, b, c) => captions.push([a, b, c]), onError: () => {} }, {
      createSocket: (url) => (socket.current = new FakeSocket(url)) as unknown as WebSocket,
    })
    live.start()
    expect(socket.current!.url).toBe('wss://example.test/ws?access_token=auth_tokens%2Fabc')
    socket.current!.onopen!()
    expect(JSON.parse(socket.current!.sent[0])).toEqual(info.setup_message)
    expect(status).toEqual(['connecting'])
    return Promise.resolve().then(async () => {
      socket.current!.onmessage!({ data: JSON.stringify({ serverContent: { outputTranscription: { text: 'Guten Tag!' } } }) })
      await new Promise((r) => setTimeout(r, 0))
      expect(captions).toContainEqual(['waiter', 'Guten Tag!', false])
    })
  })

  it('reports a clear error if the service closes before the session starts', () => {
    const errors: string[] = []
    const status: string[] = []
    const socket = { current: null as FakeSocket | null }
    const live = new LiveSession(info, { onStatus: (s) => status.push(s), onCaption: () => {}, onError: (m) => errors.push(m) }, {
      createSocket: (url) => (socket.current = new FakeSocket(url)) as unknown as WebSocket,
    })
    live.start()
    socket.current!.onclose!()
    expect(errors[0]).toMatch(/closed the connection/i)
    expect(status).toContain('error')
  })

  it('converts audio between float, PCM16 and base64 without loss of shape', () => {
    const pcm = floatToPcm16(new Float32Array([0, 1, -1, 0.5]))
    expect(Array.from(pcm)).toEqual([0, 32767, -32768, 16383])
    const round = base64ToPcm16(bytesToBase64(new Uint8Array(pcm.buffer)))
    expect(Array.from(round)).toEqual(Array.from(pcm))
  })
})

describe('secrets and hygiene', () => {
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((f) => {
      const p = join(dir, f)
      return statSync(p).isDirectory() ? files(p) : [p]
    })
  }
  const src = files(join(process.cwd(), 'src')).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes(`${join('src', 'test')}`))

  it('never reads a Gemini, translate or JWT key in browser code', () => {
    for (const f of src) {
      const text = readFileSync(f, 'utf8')
      expect(text, f).not.toMatch(/GEMINI_LIVE_API_KEY|GOOGLE_TRANSLATE_API_KEY|JWT_SECRET|x-goog-api-key|DATABASE_URL/i)
      expect(text, f).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/)
    }
  })

  it('only reads public VITE_ variables', () => {
    const vars = new Set<string>()
    for (const f of src) for (const m of readFileSync(f, 'utf8').matchAll(/import\.meta\.env\.([A-Z_]+)/g)) vars.add(m[1])
    expect([...vars].sort()).toEqual(['VITE_API_BASE_URL', 'VITE_GOOGLE_CLIENT_ID'])
  })

  it('does not store session tokens in web storage', () => {
    for (const f of src) {
      const text = readFileSync(f, 'utf8')
      for (const m of text.matchAll(/(?:localStorage|sessionStorage)\.setItem\(([^,]+),/g)) {
        expect(m[1], f).not.toMatch(/token|session|cookie|credential/i)
      }
    }
  })
})

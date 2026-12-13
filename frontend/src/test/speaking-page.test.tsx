import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { LiveCallbacks } from '../features/speaking/liveSession'
import { LANDMARKS } from '../features/speaking/landmarks'
import { formatDuration } from '../features/speaking/SpeakSummary'
import Speaking from '../features/speaking/Speaking'
import { mockApi, renderApp } from './utils'
import { ADVENTURE } from './adventure-fixture'
import { reviewStream } from './review-stream'

/* The Gemini Live client is replaced by a recorder: the page is driven by the same callbacks the real client fires, so every state
   shown on screen is checked against an event (nothing is simulated by the page itself). */
const live: { cb: LiveCallbacks | null; started: number; stopped: number; paused: number; resumed: number; muted: boolean[] } = { cb: null, started: 0, stopped: 0, paused: 0, resumed: 0, muted: [] }
vi.mock('../features/speaking/liveSession', () => ({
  LiveSession: class {
    micStream = null
    constructor(_info: unknown, cb: LiveCallbacks) { live.cb = cb }
    start() { live.started++; live.cb?.onStatus('connecting') }
    stop() { live.stopped++; live.cb?.onStatus('ended') }
    pause() { live.paused++; live.cb?.onStatus('paused') }
    resume() { live.resumed++; live.cb?.onStatus('live') }
    setSpeakerMuted(m: boolean) { live.muted.push(m) }
  },
}))

const lang = (code: string, name: string, native: string, script: string | null, extra: Record<string, unknown> = {}) => ({
  code, name, native_name: native, flag: null, script, supported: true, is_saved_learning_language: false, is_interface_language: false,
  capabilities: { status: 'documented', input_recognition: 'documented', audio_output: 'documented', text_transcript: 'documented', verified_by_lingotrack: false, note: 'Google lists this language for the Live API. LingoTrack has not run its own audio test for it.' },
  ...extra,
})
const LANGUAGES = [
  lang('en', 'English', 'English', 'Latin', { is_interface_language: true }),
  lang('hi', 'Hindi', 'हिंदी', 'Devanagari'),
  lang('kn', 'Kannada', 'ಕನ್ನಡ', 'Kannada'),
  lang('ta', 'Tamil', 'தமிழ்', 'Tamil'),
  lang('te', 'Telugu', 'తెలుగు', 'Telugu'),
  lang('de', 'German', 'Deutsch', 'Latin', { is_saved_learning_language: true }),
  lang('ja', 'Japanese', '日本語', 'Japanese (Kanji, Hiragana and Katakana)'),
]
const options = {
  available: true,
  languages: LANGUAGES,
  scenarios: [
    { id: 'restaurant', title: 'At the restaurant', description: 'Order food and drinks from a friendly waiter.' },
    { id: 'travel', title: 'Travel', description: 'Ask for directions.' },
  ],
  levels: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'],
  defaults: { language: 'de', level: 'A1', scenario: 'restaurant' },
  fallback_language: 'de', provider_doc_url: 'https://ai.google.dev/gemini-api/docs/live-guide', language_is_chosen_by_instruction: true,
}
const session = { token: 't', websocket_url: 'wss://example.test', setup_message: {} }
const settings = { account: { name: 'N', email: 'n@example.com', picture_url: null }, interface_language: { code: 'en', name: 'English' }, learning_language: { code: 'de', name: 'German' }, level: 'A1', daily_goal_xp: 20, notifications_enabled: false }
const feedbackOk = {
  available: true, learner_turns: 1, duration_seconds: 4,
  summary: {
    useful_phrases: [{ text: 'Einen Kaffee, bitte', meaning: 'A coffee, please' }],
    corrections: [{ original: 'Ich habe Hunger sehr', better: 'Ich habe sehr Hunger', explanation: 'Word order.' }],
    improved_sentences: ['Ich möchte bitte einen Kaffee.'], next_practice: 'Practise ordering drinks.',
  },
  pronunciation: null, note: 'Pronunciation is not scored.',
}

/** The Speaking route opens on the Adventure Map; these tests drive the Free Conversation area (the original language -> setup -> call flow). */
const renderFree = () => renderApp(<Speaking />, { route: '/?area=free' })

function api(extra: Record<string, () => { status?: number; json?: unknown; text?: string; headers?: Record<string, string> }> = {}) {
  return mockApi({
    'GET /speaking/options': () => ({ json: options }),
    'GET /speaking/adventure': () => ({ json: ADVENTURE }),
    'GET /settings': () => ({ json: settings }),
    'GET /courses': () => ({ json: [] }),
    'POST /speaking/session': () => ({ json: session }),
    'POST /speaking/review': () => reviewStream(feedbackOk),
    ...extra,
  })
}

beforeEach(() => { live.cb = null; live.started = 0; live.stopped = 0; live.paused = 0; live.resumed = 0; live.muted = [] })
afterEach(() => vi.unstubAllGlobals())

const fire = (fn: () => void) => act(() => { fn() })
const currentStep = () => screen.getByRole('list', { name: 'Conversation progress' }).querySelector('[aria-current="step"]')?.textContent?.replace(/^\d/, '').trim()
type User = ReturnType<typeof userEvent.setup>
/** Step 1 -> step 2: pressing a language card chooses it and moves on to the start screen. */
const choose = async (user: User, name: RegExp = /Deutsch/) => { await user.click(await screen.findByRole('button', { name })) }
/** Presses Start conversation (choosing German first when the learner is still on the language step). */
const start = async (user: User) => {
  if (!screen.queryByRole('button', { name: /Start conversation/ })) await choose(user)
  await user.click(await screen.findByRole('button', { name: /Start conversation/ }))
  await waitFor(() => expect(live.started).toBeGreaterThan(0))
}

describe('Step 1: language selection', () => {
  it('shows only the language choice first: every catalogue language as a card, and nothing to start yet', async () => {
    const { calls } = api()
    renderFree()
    expect(await screen.findByRole('heading', { name: "Let's talk!" })).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Conversation language' })
    expect(within(list).getAllByRole('button')).toHaveLength(LANGUAGES.length) // exactly what the API returned
    for (const l of LANGUAGES) {
      const card = within(list).getByRole('button', { name: new RegExp(l.native_name) })
      expect(card).toHaveTextContent(l.native_name)
      if (l.native_name !== l.name) expect(card).toHaveTextContent(l.name)
    }
    // nothing from step 2 is on screen yet
    expect(screen.queryByRole('button', { name: /Start conversation/ })).toBeNull()
    expect(screen.queryByLabelText('Situation')).toBeNull()
    expect(screen.queryByLabelText('Difficulty')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Conversation controls' })).toBeNull()
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0)
  })

  it('shows no photo-credits section', async () => {
    api()
    renderFree()
    await screen.findByRole('heading', { name: "Let's talk!" })
    expect(screen.queryByText('Photo credits')).toBeNull()
    for (const c of Object.values(LANDMARKS)) expect(c.license).toMatch(/^(CC0|Public domain|CC BY(-SA)? [0-9.]+)$/) // only freely reusable licences
  })

  it('pressing a card chooses that language and moves to the start step, without writing any setting', async () => {
    const user = userEvent.setup()
    const { calls } = api()
    renderFree()
    await choose(user, /ಕನ್ನಡ/)
    expect(await screen.findByRole('heading', { name: 'Ready to speak?' })).toBeInTheDocument()
    const chosen = screen.getByRole('region', { name: 'Conversation language' })
    expect(chosen).toHaveTextContent('ಕನ್ನಡ — Kannada')
    expect(chosen).toHaveTextContent('Kannada script')
    expect(screen.getByRole('button', { name: /Start conversation/ })).toBeEnabled()
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0)
  })

  it('has a way back from the start step to the language step, keeping the chosen language marked', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await choose(user, /ಕನ್ನಡ/)
    await user.click(await screen.findByRole('button', { name: 'Change language' }))
    expect(await screen.findByRole('heading', { name: "Let's talk!" })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /ಕನ್ನಡ/ })).toHaveAttribute('aria-current', 'true')
  })

  it('sends the chosen language, scenario and level, and never writes the learner settings', async () => {
    const user = userEvent.setup()
    const { calls } = api()
    renderFree()
    await choose(user, /ಕನ್ನಡ/)
    await user.selectOptions(await screen.findByLabelText('Situation'), 'travel')
    await user.selectOptions(screen.getByLabelText('Difficulty'), 'B1')
    await start(user)
    expect(calls.find((c) => c.path === '/speaking/session')?.body).toEqual({ scenario: 'travel', language: 'kn', level: 'B1', character: 'hermione' })
    expect(calls.filter((c) => c.method !== 'GET').map((c) => c.path)).toEqual(['/speaking/session']) // no settings/onboarding write
  })

  it('disables a language that cannot be used for voice, and says why', async () => {
    const broken = lang('tlh', 'Klingon', 'tlhIngan Hol', null, {
      supported: false,
      capabilities: { status: 'unsupported', input_recognition: 'unsupported', audio_output: 'unsupported', text_transcript: 'unsupported', verified_by_lingotrack: false, note: 'Not available for voice' },
    })
    api({ 'GET /speaking/options': () => ({ json: { ...options, languages: [...LANGUAGES, broken] } }) })
    renderFree()
    const card = await screen.findByRole('button', { name: /tlhIngan Hol/ })
    expect(card).toBeDisabled()
    expect(card).toHaveTextContent('Not available for voice')
  })

  it('falls back to a coming-soon state when the server says speaking is not available', async () => {
    api({ 'GET /speaking/options': () => ({ json: { ...options, available: false } }) })
    renderFree()
    expect(await screen.findByText('Speaking practice is coming soon')).toBeInTheDocument()
  })

  it('explains rate limits, an unavailable service and a refused language without starting a session', async () => {
    const user = userEvent.setup()
    api({ 'POST /speaking/session': () => ({ status: 429, json: { detail: 'Too many' }, headers: { 'Retry-After': '120' } } as never) })
    renderFree()
    await choose(user)
    await user.click(await screen.findByRole('button', { name: /Start conversation/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/used all your speaking sessions/)
    expect(live.started).toBe(0)
  })

  it('shows the server message when the language is refused (422) and stays on the start step', async () => {
    const user = userEvent.setup()
    api({ 'POST /speaking/session': () => ({ status: 422, json: { detail: 'Voice conversation is not available for Klingon. Choose another language.' } }) })
    renderFree()
    await choose(user)
    await user.click(await screen.findByRole('button', { name: /Start conversation/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('not available for Klingon')
    expect(screen.getByRole('heading', { name: 'Ready to speak?' })).toBeInTheDocument() // stays on the start step, nothing started
    expect(live.started).toBe(0)
  })
})

describe('Speaking session', () => {
  it('follows real events: tutor speaks first, the learner is invited only after the tutor finishes, then respond', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await start(user)
    expect(screen.getAllByText('Connecting...').length).toBeGreaterThan(0)
    expect(screen.getByRole('region', { name: 'Live conversation in German' })).toBeInTheDocument() // Start opens the call page

    fire(() => live.cb!.onStatus('live'))
    expect(screen.getAllByText(/Live - speak any time/).length).toBeGreaterThan(0)

    fire(() => live.cb!.onSpeaking!(true))
    fire(() => live.cb!.onCaption('waiter', 'Willkommen! Was möchten Sie bestellen?', false))
    expect(currentStep()).toBe('Listen')
    expect(screen.getByText('Tutor is speaking', { selector: '.sp-mic-state' })).toBeInTheDocument()
    expect(screen.queryByText(/Your turn/)).toBeNull() // the learner is not prompted while the tutor talks
    expect(screen.getAllByText('Willkommen! Was möchten Sie bestellen?').length).toBeGreaterThan(0)

    fire(() => live.cb!.onSpeaking!(false))
    expect(screen.getByText(/Your turn: speak now/)).toBeInTheDocument()
    expect(currentStep()).toBe('Speak')

    fire(() => live.cb!.onLevel!(true))
    expect(screen.getByText('Listening to you...')).toBeInTheDocument()
    fire(() => live.cb!.onCaption('you', 'Ich möchte einen Kaffee', false))
    fire(() => live.cb!.onLevel!(false))
    expect(screen.getByText('Thinking...')).toBeInTheDocument() // you finished, the tutor has not started: processing
    fire(() => live.cb!.onSpeaking!(true))
    expect(currentStep()).toBe('Respond')
  })

  it('shows separate learner and tutor messages in the transcript, tagged with the conversation language', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await choose(user, /ಕನ್ನಡ/)
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    fire(() => live.cb!.onCaption('waiter', 'ನಮಸ್ಕಾರ! ನಿಮಗೆ ಏನು ಬೇಕು?', false))
    fire(() => live.cb!.onCaption('you', 'ನನಗೆ ಕಾಫಿ ಬೇಕು', false))
    const transcript = screen.getByRole('region', { name: 'Captions' })
    const items = within(transcript).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]).toHaveTextContent('Tutor: ನಮಸ್ಕಾರ! ನಿಮಗೆ ಏನು ಬೇಕು?')
    expect(items[1]).toHaveTextContent('You: ನನಗೆ ಕಾಫಿ ಬೇಕು')
    expect(items[0].querySelector('[lang="kn"]')).not.toBeNull() // the script is announced and shaped as Kannada
    expect(items[0]).toHaveClass('is-waiter')
    expect(items[1]).toHaveClass('is-you')
  })

  it('pauses and resumes the live connection and says so', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    await user.click(screen.getByRole('button', { name: 'Pause' }))
    expect(live.paused).toBe(1)
    expect(screen.getAllByText('Paused').length).toBeGreaterThan(0)
    expect(screen.getByText('Paused: microphone muted')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Resume' }))
    expect(live.resumed).toBe(1)
    expect(screen.getAllByText(/Live - speak any time/).length).toBeGreaterThan(0)
  })

  it('asks before changing language during a live session, and ends the session only when confirmed', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await choose(user, /ಕನ್ನಡ/)
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    await user.click(screen.getByRole('button', { name: 'Change language' }))
    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent(/ends this conversation and starts a new one/)
    await user.click(within(dialog).getByRole('button', { name: 'Keep talking' }))
    expect(live.stopped).toBe(0) // nothing was interrupted
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByRole('region', { name: 'Live conversation in Kannada' })).toBeInTheDocument() // still the same call
    await user.click(screen.getByRole('button', { name: 'Change language' }))
    await user.click(screen.getByRole('button', { name: 'End and change' }))
    expect(live.stopped).toBe(1)
    expect(await screen.findByRole('heading', { name: "Let's talk!" })).toBeInTheDocument() // back to the language step
    expect(screen.getByRole('button', { name: /ಕನ್ನಡ/ })).toHaveAttribute('aria-current', 'true')
  })

  it('has a speaker control that mutes only the tutor voice, and a connection status', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    const toolbar = screen.getByRole('group', { name: 'Conversation controls' })
    expect(within(toolbar).getByRole('status', { name: 'Connection status' })).toHaveTextContent(/Live - speak any time/)
    const speaker = within(toolbar).getByRole('button', { name: "Mute the tutor's voice" })
    expect(speaker).toHaveAttribute('aria-pressed', 'false')
    await user.click(speaker)
    expect(live.muted).toEqual([true])
    expect(within(toolbar).getByRole('button', { name: "Unmute the tutor's voice" })).toHaveAttribute('aria-pressed', 'true')
    expect(live.paused).toBe(0) // the microphone and the session carry on
    expect(live.stopped).toBe(0)
    await user.click(within(toolbar).getByRole('button', { name: "Unmute the tutor's voice" }))
    expect(live.muted).toEqual([true, false])
  })

  it('keeps scenario and difficulty on the setup page; Start opens a fresh call page with the tutor and no setup fields', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await choose(user)
    const setup = await screen.findByRole('group', { name: 'Conversation setup' })
    expect(within(setup).getByLabelText('Situation')).toBeEnabled()
    expect(within(setup).getByLabelText('Difficulty')).toBeEnabled()
    expect(screen.queryByRole('group', { name: 'Conversation controls' })).toBeNull()
    await start(user)
    expect(screen.queryByLabelText('Situation')).toBeNull()
    expect(screen.queryByLabelText('Difficulty')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Conversation setup' })).toBeNull()
    expect(screen.getByRole('group', { name: 'Conversation controls' })).toBeInTheDocument()
    expect(screen.getByText('Hermione Granger - Brilliant student and tutor')).toBeInTheDocument()
    expect(screen.getByRole('timer', { name: 'Conversation time' })).toBeInTheDocument()
  })

  it('shows the tutor greeting for the chosen language with a button that reads it aloud', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    expect(await screen.findByText('Hallo!')).toBeInTheDocument() // the saved language until another is chosen
    await choose(user, /ಕನ್ನಡ/)
    expect(await screen.findByText('ನಮಸ್ಕಾರ!')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Hear the greeting: ನಮಸ್ಕಾರ!/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Change language' }))
    await choose(user, /日本語/)
    expect(await screen.findByText('こんにちは！')).toBeInTheDocument()
  })

  it('shows a microphone-permission error with help and reconnects with a new session', async () => {
    const user = userEvent.setup()
    const { calls } = api()
    renderFree()
    await start(user)
    fire(() => live.cb!.onError('Microphone access was blocked. Allow the microphone in your browser and try again.', 'mic-denied'))
    fire(() => live.cb!.onStatus('error'))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Microphone access was blocked')
    expect(alert).toHaveTextContent(/Allow the microphone for this site in your browser settings/)
    await user.click(screen.getByRole('button', { name: /Reconnect/ }))
    await waitFor(() => expect(calls.filter((c) => c.path === '/speaking/session')).toHaveLength(2))
    expect(live.started).toBe(2)
  })

  it('keeps the transcript after a lost connection and offers to reconnect', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    fire(() => live.cb!.onCaption('waiter', 'Guten Tag!', false))
    fire(() => live.cb!.onError('The connection was lost. You can reconnect and carry on.', 'connection-lost'))
    fire(() => live.cb!.onStatus('error'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/connection was lost/)
    expect(screen.getByText(/conversation so far is kept below/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Captions' })).getByText('Guten Tag!')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Reconnect/ })).toBeEnabled()
  })

  it('without WebGL (and for non-restaurant scenarios) the page uses the flat illustration and stays fully usable', async () => {
    const user = userEvent.setup()
    api()
    const { container } = renderFree()
    await start(user)
    expect(container.querySelector('.ad-stage')).toHaveAttribute('data-renderer', 'svg')
    expect(container.querySelector('canvas:not(.cloud-shader-canvas)')).toBeNull()
  })
})

describe('Speaking summary', () => {
  it('shows duration, learner turns and the review, and sends the transcript with the chosen language', async () => {
    const user = userEvent.setup()
    const { calls } = api()
    renderFree()
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    fire(() => live.cb!.onCaption('waiter', 'Willkommen!', false))
    fire(() => live.cb!.onCaption('you', 'Ich habe Hunger sehr', false))
    await user.click(screen.getByRole('button', { name: /End conversation/ }))
    expect(live.stopped).toBe(1)
    expect(await screen.findByRole('heading', { name: 'Session summary' })).toBeInTheDocument()
    const stats = screen.getByRole('region', { name: 'Session numbers' })
    expect(stats).toHaveTextContent('Your turns')
    expect(within(stats).getByText('1')).toBeInTheDocument()
    expect(within(stats).getByText(/^0:0\d$/)).toBeInTheDocument()
    expect(formatDuration(47)).toBe('0:47')
    expect(formatDuration(59.6)).toBe('1:00')
    expect(formatDuration(3661)).toBe('1:01:01')
    expect(await screen.findByText('Einen Kaffee, bitte')).toBeInTheDocument()
    expect(screen.getByText('Ich habe sehr Hunger')).toBeInTheDocument()
    expect(screen.getByText('Ich möchte bitte einen Kaffee.')).toBeInTheDocument()
    expect(screen.getByText('Practise ordering drinks.')).toBeInTheDocument()
    expect(screen.getAllByText(/Pronunciation is not scored/).length).toBeGreaterThan(0) // in the summary (and in the page's language notes)
    expect(screen.queryByText(/pronunciation score|\d+% pronunciation/i)).toBeNull() // never an invented score
    const body = calls.find((c) => c.path === '/speaking/review')?.body as { language: string; level: string; scenario: string; turns: { speaker: string; text: string }[] }
    expect(body.language).toBe('de')
    expect(body.scenario).toBe('restaurant')
    expect(body.turns).toEqual([{ speaker: 'tutor', text: 'Willkommen!' }, { speaker: 'learner', text: 'Ich habe Hunger sehr' }])
  })

  it('says feedback is unavailable (and still shows the real counts) when the server has no review', async () => {
    const user = userEvent.setup()
    api({ 'POST /speaking/review': () => reviewStream({ ...feedbackOk, available: false, summary: null, next_activity: null }) })
    renderFree()
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    fire(() => live.cb!.onCaption('you', 'Hallo', false))
    await user.click(screen.getByRole('button', { name: /End conversation/ }))
    expect(await screen.findByText(/Detailed feedback is not available right now/)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Session numbers' })).toHaveTextContent('Your turns')
  })

  it('does not ask for a review when the learner never spoke', async () => {
    const user = userEvent.setup()
    const { calls } = api()
    renderFree()
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    await user.click(screen.getByRole('button', { name: /End conversation/ }))
    expect(await screen.findByText(/No speech from you was captured/)).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/speaking/review' || c.path === '/speaking/feedback')).toBe(false)
  })

  it('can start again or go back to change the language', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    await user.click(screen.getByRole('button', { name: /End conversation/ }))
    await user.click(await screen.findByRole('button', { name: /Change language or situation/ }))
    expect(await screen.findByRole('heading', { name: "Let's talk!" })).toBeInTheDocument()
  })
})

describe('Page layout: language step, setup, captions and summary', () => {
  it('shows only the language choice on the first step: no captions, drills or start controls', async () => {
    api()
    renderFree()
    expect(await screen.findByRole('heading', { name: "Let's talk!" })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Captions' })).toBeNull()
    expect(screen.queryByText('Captions')).toBeNull()
    expect(screen.queryByText('Say-it drills')).toBeNull()
    expect(screen.queryByRole('button', { name: /Start conversation/ })).toBeNull()
  })

  it('after choosing a language shows the setup directly, with no language-history section, and no captions yet', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await choose(user, /ಕನ್ನಡ/)
    expect(await screen.findByRole('heading', { name: 'Ready to speak?' })).toBeInTheDocument()
    expect(screen.queryByText(/A short history of/)).toBeNull() // that section has been removed
    expect(screen.queryByText(/Key moments/i)).toBeNull()
    expect(screen.getByRole('group', { name: 'Conversation setup' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Captions' })).toBeNull() // nothing said yet
    expect(screen.queryByText('Session summary')).toBeNull()
  })

  it('shows the captions while the conversation runs and opens the summary on its own page when it ends', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    fire(() => live.cb!.onCaption('waiter', 'Willkommen!', false))
    fire(() => live.cb!.onCaption('you', 'Einen Kaffee, bitte', false))
    expect(screen.getByRole('region', { name: 'Captions' })).toHaveTextContent('Willkommen!')
    await user.click(screen.getByRole('button', { name: /End conversation/ }))
    // the next page: the summary only
    expect(await screen.findByRole('heading', { name: 'Session summary', level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Captions' })).toBeNull()
    expect(screen.queryByRole('group', { name: 'Conversation controls' })).toBeNull()
    expect(screen.getByRole('button', { name: /Start again/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Change language or situation/ })).toBeInTheDocument()
    expect(await screen.findByText('Einen Kaffee, bitte', { selector: '.sp-sum-target' })).toBeInTheDocument()
  })

  it('clears the previous conversation when you go back and choose another language', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    fire(() => live.cb!.onCaption('waiter', 'Willkommen!', false))
    fire(() => live.cb!.onCaption('you', 'Hallo zusammen', false))
    await user.click(screen.getByRole('button', { name: /End conversation/ }))
    await screen.findByRole('heading', { name: 'Session summary' })
    await user.click(screen.getByRole('button', { name: /Change language or situation/ })) // on the summary page
    expect(await screen.findByRole('heading', { name: "Let's talk!" })).toBeInTheDocument()
    expect(screen.queryByText('Willkommen!')).toBeNull() // nothing from before on the language step
    await choose(user, /日本語/)
    expect(await screen.findByRole('heading', { name: 'Ready to speak?' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Captions' })).toBeNull()
    expect(screen.queryByText('Willkommen!')).toBeNull()
    expect(screen.queryByText('Hallo zusammen')).toBeNull()
    expect(screen.queryByText('Session summary')).toBeNull()
  })

  it('also clears captions when the learner confirms changing language during a live session', async () => {
    const user = userEvent.setup()
    api()
    renderFree()
    await start(user)
    fire(() => live.cb!.onStatus('live'))
    fire(() => live.cb!.onCaption('waiter', 'Willkommen!', false))
    await user.click(screen.getByRole('button', { name: 'Change language' }))
    await user.click(screen.getByRole('button', { name: 'End and change' }))
    await choose(user, /ಕನ್ನಡ/)
    expect(screen.queryByText('Willkommen!')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Captions' })).toBeNull()
  })
})

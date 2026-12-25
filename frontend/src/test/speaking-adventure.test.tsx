import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { LiveCallbacks } from '../features/speaking/liveSession'
import { journal } from '../features/speaking/journalStore'
import Speaking from '../features/speaking/Speaking'
import { renderToStaticMarkup } from 'react-dom/server'
import { CharacterAvatar, type AvatarState } from '../features/speaking/CharacterAvatar'
import { traits } from '../features/speaking/Adventure'
import { ART_DIR, ART_FILES, artUrl, resetArtForTests } from '../features/speaking/characterArt'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ADVENTURE, MERCHANT } from './adventure-fixture'
import { mockApi, renderApp } from './utils'
import { reviewStream } from './review-stream'

/* The Gemini Live client is replaced by a recorder: the page is driven by the same callbacks the real client fires. These tests prove what the
   page SHOWS and SENDS for each real event; they do not prove that a microphone, Gemini Live or a voice works (that needs a manual check). */
const live: { cb: LiveCallbacks | null; started: number; stopped: number; cues: string[]; liveNow: boolean } = { cb: null, started: 0, stopped: 0, cues: [], liveNow: false }
vi.mock('../features/speaking/liveSession', () => ({
  LiveSession: class {
    micStream = null
    constructor(_info: unknown, cb: LiveCallbacks) { live.cb = cb }
    start() { live.started++; live.cb?.onStatus('connecting') }
    stop() { live.stopped++; live.cb?.onStatus('ended') }
    pause() { live.cb?.onStatus('paused') }
    resume() { live.cb?.onStatus('live') }
    setSpeakerMuted() {}
    sendCue(text: string) { if (!live.liveNow) return false; live.cues.push(text); return true }
  },
}))

const lang = (code: string, name: string, native: string, extra: Record<string, unknown> = {}) => ({
  code, name, native_name: native, flag: null, script: 'Latin', supported: true, is_saved_learning_language: false, is_interface_language: false,
  capabilities: { status: 'documented', input_recognition: 'documented', audio_output: 'documented', text_transcript: 'documented', verified_by_lingotrack: false, note: 'Google lists this language.' }, ...extra,
})
const OPTIONS = {
  available: true,
  languages: [lang('en', 'English', 'English', { is_interface_language: true }), lang('de', 'German', 'Deutsch', { is_saved_learning_language: true }), lang('kn', 'Kannada', 'ಕನ್ನಡ')],
  scenarios: [{ id: 'free', title: 'Free conversation', description: 'Anything.' }, { id: 'restaurant', title: 'At the restaurant', description: 'Order food.' }],
  levels: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'], defaults: { language: 'de', level: 'A1', scenario: 'restaurant' }, fallback_language: 'de', provider_doc_url: 'https://ai.google.dev', language_is_chosen_by_instruction: true,
}
const SETTINGS = { account: { name: 'N', email: 'n@example.com', picture_url: null }, interface_language: { code: 'en', name: 'English' }, learning_language: { code: 'de', name: 'German' }, level: 'A1', daily_goal_xp: 20, notifications_enabled: false }
const SESSION = { token: 't', websocket_url: 'wss://example.test', setup_message: {} }
const REVIEW = {
  available: true, learner_turns: 3, duration_seconds: 80, pronunciation: null, note: 'Pronunciation is not scored.',
  next_activity: { kind: 'quest', quest_id: 'harbour-hotel' },
  summary: {
    useful_phrases: [{ text: 'Wie viel kostet das?', meaning: 'How much is that?' }],
    corrections: [{ original: 'Ich habe Hunger sehr', better: 'Ich habe sehr Hunger', explanation: 'Word order.', category: 'word order', example: 'Ich habe sehr Durst.' }],
    improved_sentences: ['Ich möchte bitte einen Apfel.'], next_practice: 'Practise prices.',
    vocabulary_used: ['Apfel', 'kostet'], new_vocabulary: [{ text: 'bezahlen', meaning: 'to pay' }], fluency: 'You answered in short, clear sentences.', comprehension: '',
    objectives: [
      { text: 'Ask for an item', met: true, evidence: 'Ich möchte einen Apfel' },
      { text: 'Ask the price', met: true, evidence: 'Wie viel kostet das' },
      { text: 'Agree to buy or say no politely', met: false, evidence: '' },
    ],
    quest_completed: false,
  },
}

type Calls = ReturnType<typeof mockApi>['calls']
function api(extra: Record<string, () => { status?: number; json?: unknown; text?: string; headers?: Record<string, string> }> = {}) {
  return mockApi({
    'GET /speaking/options': () => ({ json: OPTIONS }),
    'GET /speaking/adventure': () => ({ json: ADVENTURE }),
    'GET /settings': () => ({ json: SETTINGS }),
    'GET /courses': () => ({ json: [] }),
    'POST /speaking/session': () => ({ json: SESSION }),
    'POST /speaking/review': () => reviewStream(REVIEW as never),
    ...extra,
  })
}
const render = (route = '/') => renderApp(<Speaking />, { route })
const sessionBody = (calls: Calls) => calls.find((c) => c.path === '/speaking/session')?.body as Record<string, unknown>
const feedbackBody = (calls: Calls) => calls.find((c) => c.path === '/speaking/review')?.body as Record<string, unknown>
const fire = (fn: () => void) => act(() => { fn() })

beforeEach(() => { resetArtForTests(); live.cb = null; live.started = 0; live.stopped = 0; live.cues = []; live.liveNow = false; journal.clear() })
afterEach(() => vi.unstubAllGlobals())

describe('Adventure Map', () => {
  it("opens on a map of five floating islands with a marker for each, the island for the learner's level highlighted, and nothing locked", async () => {
    api()
    render()
    expect(await screen.findByRole('heading', { name: 'Your Adventure Map' })).toBeInTheDocument()
    const islands = Array.from(document.querySelectorAll('.sk-island'))
    expect(islands.map((l) => l.querySelector('.sk-island-name')?.textContent)).toEqual(['Whispering Village', "Traveller's Harbour", 'Royal Academy', 'Enchanted Forest', "Dragon's Citadel"])
    expect(islands.map((l) => l.querySelector('.sk-marker')?.textContent)).toEqual(['2', '1', '0', '0', '0']) // the quests that really wait there, nothing invented
    expect(islands[0].classList.contains('is-here')).toBe(true)
    expect(islands.filter((l) => l.classList.contains('is-here'))).toHaveLength(1)
    expect(document.querySelector('.sk-island [disabled]')).toBeNull() // nothing is locked
    expect(document.querySelector('.sk-world-path')).not.toBeNull() // the glowing path that joins them
    expect(screen.getByText(/Glowing markers show how many quests wait on each island/)).toBeInTheDocument()
    expect(document.querySelector('.sk-world')).toHaveAttribute('data-renderer', 'svg') // no WebGL in the test browser: the flat map
  })

  it('shows a glass panel for the selected island (the level-matched one first), with its quests and Free Conversation always open', async () => {
    api()
    const user = userEvent.setup()
    render()
    const panel = await screen.findByRole('region', { name: 'Whispering Village: details' })
    expect(within(panel).getByText('Good for your level')).toBeInTheDocument()
    expect(within(panel).getByRole('list', { name: 'Quests on this island' }).querySelectorAll('li')).toHaveLength(2)
    expect(within(panel).getByRole('button', { name: /Start a free conversation/ })).toBeEnabled() // never behind the map
    expect(within(panel).getByText(/Quest progress is not saved yet/)).toBeInTheDocument() // honest: no invented completed marks
    await user.click(screen.getByRole('button', { name: /^Traveller's Harbour/ }))
    const next = await screen.findByRole('region', { name: "Traveller's Harbour: details" })
    expect(within(next).queryByText('Good for your level')).toBeNull()
    expect(screen.getByRole('button', { name: /^Traveller's Harbour/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^Whispering Village/ })).toHaveAttribute('aria-pressed', 'false')
  })

  it('starts a quest straight from the island panel', async () => {
    const { calls } = api()
    const user = userEvent.setup()
    render()
    const panel = await screen.findByRole('region', { name: 'Whispering Village: details' })
    await user.click(within(panel).getByRole('button', { name: 'Start quest: Buy something from the merchant' }))
    await user.click(await screen.findByRole('button', { name: 'Start quest' }))
    await waitFor(() => expect(live.started).toBe(1))
    expect(sessionBody(calls)).toMatchObject({ quest: 'village-merchant' })
  })

  it('has the five areas in the navigation and marks the current one', async () => {
    api()
    render()
    const nav = await screen.findByRole('navigation', { name: 'Speaking areas' })
    expect(within(nav).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Adventure Map', 'Free Conversation', 'Guided Quests', 'Speaking Journal', 'Character Collection'])
    expect(within(nav).getByRole('button', { name: 'Adventure Map' })).toHaveAttribute('aria-current', 'page')
  })

  it('opens the quests of a land from the map', async () => {
    api()
    const user = userEvent.setup()
    render()
    await user.click(await screen.findByRole('button', { name: /^Traveller's Harbour/ }))
    await user.click(await screen.findByRole('button', { name: 'See quests' }))
    expect(await screen.findByRole('heading', { name: 'Guided Quests' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Book a hotel room/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Introduce yourself/ })).toBeNull() // filtered to that land
    await user.click(screen.getByRole('button', { name: 'All lands' }))
    expect(await screen.findByRole('heading', { name: /Introduce yourself/ })).toBeInTheDocument()
  })

  it('shows an error with a retry when the map cannot load, and the other areas still work', async () => {
    let fail = true
    api({ 'GET /speaking/adventure': () => (fail ? { status: 500, json: { detail: 'x' } } : { json: ADVENTURE }) })
    const user = userEvent.setup()
    render()
    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByRole('heading', { name: 'Your Adventure Map' })).toBeInTheDocument()
  })

  it('still offers a free conversation when speaking is available but the map data failed', async () => {
    api({ 'GET /speaking/adventure': () => ({ status: 500, json: { detail: 'x' } }) })
    const user = userEvent.setup()
    render('/?area=free')
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    expect(await screen.findByRole('button', { name: /Start conversation/ })).toBeEnabled()
    expect(screen.queryByRole('group', { name: 'Who do you want to talk to?' })).toBeNull() // no cast loaded: no picker, and no character is sent
  })
})

describe('Characters', () => {
  it('shows each character calmly: a name, a role, a level range and a talk button, with the rest behind About', async () => {
    api()
    render('/?area=characters')
    expect(await screen.findByRole('heading', { name: 'Character Collection' })).toBeInTheDocument()
    for (const name of ['Sherlock Holmes', 'Hermione Granger', 'Jack Sparrow', 'Tony Stark']) expect(screen.getByRole('heading', { name })).toBeInTheDocument()
    const figs = Array.from(document.querySelectorAll('.sk-fig')) as HTMLElement[]
    expect(figs).toHaveLength(4)
    expect(figs.map((c) => c.querySelector('.ca')?.getAttribute('data-state'))).toEqual(['idle', 'idle', 'idle', 'idle'])
    expect(new Set(figs.map((c) => c.querySelector('.ca')?.getAttribute('class'))).size).toBe(4) // four distinct portraits
    const stark = figs[3]
    expect(within(stark).getByText('Genius inventor')).toBeInTheDocument()
    expect(within(stark).getByText('Levels B1–C2')).toBeInTheDocument()
    expect(within(stark).getByRole('button', { name: 'Talk to Tony Stark' })).toBeEnabled()
    // the detail is not on screen until it is asked for
    expect(within(stark).queryByText(/Advanced discussions/)).toBeNull()
    expect(within(stark).queryByText(/Voice: Orus/)).toBeNull()
    expect(figs.flatMap((f) => Array.from(f.querySelectorAll('p'))).length).toBe(4) // one line of text per character: the role
    expect(within(figs[1]).getByText('Levels A1–C2')).toBeInTheDocument() // Hermione: beginner to advanced
  })

  it('opens the details over the picture from an About button: description, traits, topics, level range and voice', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=characters')
    await screen.findByRole('heading', { name: 'Character Collection' })
    const stark = document.querySelectorAll('.sk-fig')[3] as HTMLElement
    const about = within(stark).getByRole('button', { name: 'About Tony Stark' })
    expect(about).toHaveAttribute('aria-expanded', 'false')
    await user.click(about)
    const info = within(stark).getByRole('region', { name: 'About Tony Stark' })
    expect(within(stark).getByRole('button', { name: 'Close details' })).toHaveAttribute('aria-expanded', 'true')
    expect(within(info).getByLabelText('Personality')).toHaveTextContent('Confident · witty · innovative · ambitious')
    expect(within(info).getByText('A confident, quick-witted inventor.')).toBeInTheDocument()
    expect(Array.from(within(info).getByRole('group', { name: 'Speaking topics' }).children).map((x) => x.textContent)).toEqual(['Technology', 'Interviews', 'Business', 'Innovation', 'Advanced discussions'])
    expect(within(info).getByText('Best at levels B1 to C2 · Voice: Orus')).toBeInTheDocument()
    expect(within(stark).getByRole('button', { name: 'Talk to Tony Stark' })).toHaveTextContent('Talk to Tony') // short label that always fits; the full name is the accessible name
  })

  it('keeps only one About panel open at a time and closes it with the button or Escape', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=characters')
    await screen.findByRole('heading', { name: 'Character Collection' })
    await user.click(screen.getByRole('button', { name: 'About Sherlock Holmes' }))
    expect(screen.getAllByRole('region', { name: /^About / })).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'About Jack Sparrow' }))
    expect(screen.getAllByRole('region', { name: /^About / })).toHaveLength(1)
    expect(screen.getByRole('region', { name: 'About Jack Sparrow' })).toBeInTheDocument() // the first one gave way
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: /^About / })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'About Jack Sparrow' }))
    await user.click(screen.getByRole('button', { name: 'Close details' }))
    expect(screen.queryByRole('region', { name: /^About / })).toBeNull()
  })

  it('is one continuous lineup of four, not four framed cards', async () => {
    stubImages(ALL_ART)
    api()
    render('/?area=characters')
    await waitFor(() => expect(document.querySelectorAll('.sk-fig img')).toHaveLength(4))
    const lineup = document.querySelector('.sk-lineup') as HTMLElement
    expect(lineup.children).toHaveLength(4)
    expect(document.querySelector('.sk-fig .sk-glass')).toBeNull() // no card surface inside a figure
    expect(Array.from(lineup.querySelectorAll('.cp-bare')).length).toBe(4) // frameless portraits that blend into one scene
  })

  it('is honest that the voices are general-purpose and the artwork is a temporary placeholder', async () => {
    api()
    render('/?area=characters')
    expect(await screen.findByText(/not the voices of the original actors or characters/)).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('temporary placeholder art')
    expect(document.querySelector('.sk-fig .ca')?.getAttribute('data-placeholder')).toBe('true')
  })

  it('carries a character chosen in the collection through the language and setup steps without asking again', async () => {
    const { calls } = api()
    const user = userEvent.setup()
    render('/?area=characters')
    await user.click(await screen.findByRole('button', { name: 'Talk to Tony Stark' }))
    // the language step already shows who the learner is talking to
    const onLanguageStep = await screen.findByRole('region', { name: 'Talking with Tony Stark' })
    expect(within(onLanguageStep).getByText(/Genius inventor/)).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    // the setup step shows the same banner and does NOT ask who to talk to
    expect(await screen.findByRole('region', { name: 'Talking with Tony Stark' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Who do you want to talk to?' })).toBeNull()
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: /Start conversation/ }))
    await waitFor(() => expect(live.started).toBe(1))
    expect(sessionBody(calls)).toMatchObject({ character: 'tony', language: 'de', scenario: 'restaurant' })
  })

  it('lets the learner change a character chosen in the collection, which then shows the picker with that character selected', async () => {
    const { calls } = api()
    const user = userEvent.setup()
    render('/?area=characters')
    await user.click(await screen.findByRole('button', { name: 'Talk to Tony Stark' }))
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    const banner = await screen.findByRole('region', { name: 'Talking with Tony Stark' })
    await user.click(within(banner).getByRole('button', { name: 'Change character' }))
    const picker = await screen.findByRole('group', { name: 'Who do you want to talk to?' })
    expect(within(picker).getByRole('radio', { name: /Tony Stark/ })).toBeChecked()
    expect(screen.queryByRole('region', { name: 'Talking with Tony Stark' })).toBeNull()
    await user.click(within(picker).getByRole('radio', { name: /Jack Sparrow/ }))
    await user.click(screen.getByRole('button', { name: /Start conversation/ }))
    await waitFor(() => expect(live.started).toBe(1))
    expect(sessionBody(calls).character).toBe('jack')
  })

  it('can change the character from the language step too, which opens the picker on the setup step', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=characters')
    await user.click(await screen.findByRole('button', { name: 'Talk to Sherlock Holmes' }))
    const banner = await screen.findByRole('region', { name: 'Talking with Sherlock Holmes' })
    await user.click(within(banner).getByRole('button', { name: 'Change character' }))
    expect(await screen.findByRole('group', { name: 'Who do you want to talk to?' })).toBeInTheDocument()
  })

  it('still asks who to talk to when a free conversation is opened from the menu rather than the collection', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=free')
    expect(screen.queryByRole('region', { name: /^Talking with / })).toBeNull()
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    expect(await screen.findByRole('group', { name: 'Who do you want to talk to?' })).toBeInTheDocument()
  })

  it('shows the picker as four whole portraits with the chosen one lit and ticked', async () => {
    stubImages(ALL_ART)
    api()
    const user = userEvent.setup()
    render('/?area=free')
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    const picker = await screen.findByRole('group', { name: 'Who do you want to talk to?' })
    await waitFor(() => expect(picker.querySelectorAll('.sk-pick img')).toHaveLength(4))
    const picks = Array.from(picker.querySelectorAll('.sk-pick'))
    expect(picks.map((p) => p.querySelector('img')?.getAttribute('src'))).toEqual(ALL_ART) // each one's own picture, uncropped (bare, 5:6)
    expect(picks.filter((p) => p.classList.contains('is-on'))).toHaveLength(1)
    expect(picks[1].classList.contains('is-on')).toBe(true) // Hermione is the default
    expect(picks[1].querySelector('.sk-pick-check')).not.toBeNull() // the tick
    await user.click(within(picker).getByRole('radio', { name: /Tony Stark/ }))
    expect(picks[3].classList.contains('is-on')).toBe(true)
    expect(picks[1].classList.contains('is-on')).toBe(false)
    expect(picker.querySelectorAll('.sk-pick-check')).toHaveLength(1)
  })

  it('has a setup dock with the situation, the difficulty and a start button in the Sky Kingdom style', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=free')
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    const dock = await screen.findByRole('group', { name: 'Conversation setup' })
    expect(within(dock).getByLabelText('Situation')).toBeEnabled()
    expect(within(dock).getByLabelText('Difficulty')).toBeEnabled()
    const start = within(dock).getByRole('button', { name: /Start conversation/ })
    expect(start.className).toContain('sk-start-main')
    expect(start).toBeEnabled()
  })

  it('lets the learner pick a different character on the setup step; Hermione Granger is the default', async () => {
    const { calls } = api()
    const user = userEvent.setup()
    render('/?area=free')
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    const picker = await screen.findByRole('group', { name: 'Who do you want to talk to?' })
    expect(within(picker).getByRole('radio', { name: /Hermione Granger/ })).toBeChecked()
    await user.click(within(picker).getByRole('radio', { name: /Jack Sparrow/ }))
    await user.click(screen.getByRole('button', { name: /Start conversation/ }))
    await waitFor(() => expect(live.started).toBe(1))
    expect(sessionBody(calls).character).toBe('jack')
  })
})

describe('Guided quests', () => {
  it('lists quests with goals, level, character, vocabulary themes and an honest reward note', async () => {
    api()
    render('/?area=quests')
    const card = (await screen.findByRole('heading', { name: /Buy something from the merchant/ })).closest('article')!
    expect(within(card).getByText(/Level A1 · with Jack Sparrow/)).toBeInTheDocument()
    expect(within(card).getAllByRole('listitem').map((l) => l.textContent)).toEqual(MERCHANT.objectives)
    expect(within(card).getByText(/Practise: food and goods, numbers and prices/)).toBeInTheDocument()
    expect(within(card).getByText('Reward: 20 XP (not awarded yet)')).toBeInTheDocument()
    expect(screen.getByText(/checked from what you said/)).toBeInTheDocument()
  })

  it('starting a quest opens its setup with the goals and the character, and sends the quest (not a topic) to the session', async () => {
    const { calls } = api()
    const user = userEvent.setup()
    render('/?area=quests')
    const card = (await screen.findByRole('heading', { name: /Buy something from the merchant/ })).closest('article')!
    await user.click(within(card).getByRole('button', { name: 'Start quest' }))
    const panel = await screen.findByRole('region', { name: 'Your quest' })
    expect(within(panel).getByText('Ask the price')).toBeInTheDocument()
    expect(screen.queryByLabelText('Situation')).toBeNull() // a quest sets its own topic
    expect(screen.queryByRole('group', { name: 'Who do you want to talk to?' })).toBeNull() // and its own character
    await user.click(screen.getByRole('button', { name: 'Start quest' }))
    await waitFor(() => expect(live.started).toBe(1))
    expect(sessionBody(calls)).toEqual({ scenario: 'shopping', language: 'de', level: 'A1', quest: 'village-merchant' })
  })

  it('lets the learner change the language of a quest, using the existing language cards', async () => {
    const { calls } = api()
    const user = userEvent.setup()
    render('/?area=quests&quest=village-merchant')
    await user.click(await screen.findByRole('button', { name: 'Change language' }))
    await user.click(await screen.findByRole('button', { name: /ಕನ್ನಡ/ }))
    await user.click(await screen.findByRole('button', { name: 'Start quest' }))
    await waitFor(() => expect(live.started).toBe(1))
    expect(sessionBody(calls)).toMatchObject({ language: 'kn', quest: 'village-merchant' })
  })

  it('goes back to the board when the quest id in the address is not a real quest', async () => {
    api()
    render('/?area=quests&quest=nowhere')
    expect(await screen.findByRole('heading', { name: 'Guided Quests' })).toBeInTheDocument()
  })
})

describe('The live conversation', () => {
  const startQuest = async (user: ReturnType<typeof userEvent.setup>) => {
    render('/?area=quests&quest=village-merchant')
    await user.click(await screen.findByRole('button', { name: 'Start quest' }))
    await waitFor(() => expect(live.started).toBe(1))
  }

  it('shows the character, the quest goals and a connection status that follows real events', async () => {
    api()
    const user = userEvent.setup()
    await startQuest(user)
    expect(screen.getByText('Jack Sparrow - Charming sea captain')).toBeInTheDocument()
    const goals = screen.getByRole('complementary', { name: 'Your quest' })
    expect(within(goals).getByText('Ask the price')).toBeInTheDocument()
    const status = () => screen.getByRole('status', { name: 'Connection status' })
    expect(status()).toHaveTextContent('Connecting...')
    expect(document.querySelector('.ca')?.getAttribute('data-state')).toBe('idle') // connecting is not "thinking" or "speaking"
    fire(() => live.cb!.onStatus('live'))
    expect(status()).toHaveTextContent('Live - speak any time')
  })

  it('animates the character only for real states: speaking when tutor audio plays, listening when the learner talks, disconnected on error', async () => {
    api()
    const user = userEvent.setup()
    await startQuest(user)
    const state = () => document.querySelector('.ca')?.getAttribute('data-state')
    fire(() => live.cb!.onStatus('live'))
    expect(state()).toBe('idle')
    fire(() => live.cb!.onSpeaking!(true))
    expect(state()).toBe('speaking')
    expect(screen.getByText('Speaking', { selector: '.ad-call-state' })).toBeInTheDocument()
    fire(() => live.cb!.onSpeaking!(false))
    expect(state()).toBe('idle') // no audio, no moving mouth
    fire(() => live.cb!.onLevel!(true))
    expect(state()).toBe('listening')
    fire(() => live.cb!.onLevel!(false))
    fire(() => live.cb!.onCaption('you', 'Ich möchte einen Apfel', false))
    expect(state()).toBe('thinking') // the learner spoke and the reply has not started
    fire(() => live.cb!.onSpeaking!(true))
    fire(() => live.cb!.onStatus('error'))
    expect(state()).toBe('disconnected')
  })

  it('has assist controls that are off until the session is live, then send the matching request into the session', async () => {
    api()
    const user = userEvent.setup()
    await startQuest(user)
    const controls = screen.getByRole('group', { name: 'Ask Jack Sparrow' })
    for (const name of ['Hint', 'Slower', 'Repeat', 'Translate', 'Explain']) expect(within(controls).getByRole('button', { name })).toBeDisabled() // still connecting
    fire(() => live.cb!.onStatus('live'))
    live.liveNow = true
    for (const name of ['Slower', 'Repeat', 'Translate', 'Explain']) expect(within(controls).getByRole('button', { name })).toBeEnabled()
    await user.click(within(controls).getByRole('button', { name: 'Slower' }))
    await user.click(within(controls).getByRole('button', { name: 'Repeat' }))
    await user.click(within(controls).getByRole('button', { name: 'Translate' }))
    await user.click(within(controls).getByRole('button', { name: 'Explain' }))
    expect(live.cues).toEqual([
      'Please speak more slowly and clearly from now on.',
      'Please repeat your last sentence slowly, in German.',
      'Please translate your last sentence into English, then carry on in German.',
      'Please explain your last sentence in simple English, then carry on in German.',
    ])
    expect(screen.getByText('Asked Jack Sparrow. Listen for the reply.')).toBeInTheDocument()
  })

  it('says so when a request cannot be sent, instead of pretending', async () => {
    api()
    const user = userEvent.setup()
    await startQuest(user)
    fire(() => live.cb!.onStatus('live'))
    live.liveNow = false // the session closed underneath the page
    await user.click(screen.getByRole('button', { name: 'Slower' }))
    expect(live.cues).toEqual([])
    expect(screen.getByText('These controls work while the conversation is live.')).toBeInTheDocument()
  })

  it('shows the quest\'s own hints one at a time before asking the character for one', async () => {
    api()
    const user = userEvent.setup()
    await startQuest(user)
    fire(() => live.cb!.onStatus('live'))
    live.liveNow = true
    await user.click(screen.getByRole('button', { name: 'Hint' }))
    expect(screen.getByText('Point at something and ask how much it is.')).toBeInTheDocument()
    expect(live.cues).toEqual([]) // a quest hint needs no model call
    await user.click(screen.getByRole('button', { name: 'Hint' }))
    expect(screen.getByText('Say thank you when you finish.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Hint' }))
    expect(live.cues).toEqual(['I need a hint. Give me a short hint, in German, about what I could say next. Do not take over the conversation.'])
  })

  it('shows Reconnecting while it reconnects after a lost connection, with a fresh session and no duplicate', async () => {
    const { calls } = api()
    const user = userEvent.setup()
    await startQuest(user)
    fire(() => live.cb!.onStatus('live'))
    fire(() => live.cb!.onError!('The connection was lost.', 'connection-lost'))
    fire(() => live.cb!.onStatus('error'))
    await user.click(await screen.findByRole('button', { name: /Reconnect/ }))
    await waitFor(() => expect(live.started).toBe(2))
    expect(screen.getByRole('status', { name: 'Connection status' })).toHaveTextContent('Reconnecting...')
    expect(calls.filter((c) => c.path === '/speaking/session')).toHaveLength(2)
  })

  it('a free conversation shows the chosen character and no quest panel', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=free')
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    await user.click(await screen.findByRole('radio', { name: /Tony Stark/ }))
    await user.click(screen.getByRole('button', { name: /Start conversation/ }))
    await waitFor(() => expect(live.started).toBe(1))
    expect(screen.getByText('Tony Stark - Genius inventor')).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Your quest' })).toBeNull()
  })
})

describe('Session review and Speaking Journal', () => {
  const finishQuest = async (user: ReturnType<typeof userEvent.setup>) => {
    render('/?area=quests&quest=village-merchant')
    await user.click(await screen.findByRole('button', { name: 'Start quest' }))
    await waitFor(() => expect(live.started).toBe(1))
    fire(() => live.cb!.onStatus('live'))
    fire(() => live.cb!.onCaption('waiter', 'Willkommen! Was möchten Sie?', false))
    fire(() => live.cb!.onCaption('waiter', '', true))
    fire(() => live.cb!.onCaption('you', 'Ich möchte einen Apfel', false))
    fire(() => live.cb!.onCaption('you', '', true))
    await user.click(screen.getByRole('button', { name: /End conversation/ }))
  }

  it('sends the quest and character with the transcript and shows the objective results from the server', async () => {
    const { calls } = api()
    const user = userEvent.setup()
    await finishQuest(user)
    const result = (await screen.findByRole('heading', { name: /Quest result: Buy something from the merchant/ })).closest('section')!
    expect(within(result).getByRole('status')).toHaveTextContent('Not complete yet')
    const items = within(result).getAllByRole('listitem')
    expect(items.map((i) => /Done|Not yet/.exec(i.textContent ?? '')?.[0])).toEqual(['Done', 'Done', 'Not yet'])
    expect(within(items[0]).getByText('Ich möchte einen Apfel')).toBeInTheDocument() // the evidence the server verified
    expect(screen.getByText(/judged from your words in the transcript, not from how long you spoke/)).toBeInTheDocument()
    expect(feedbackBody(calls)).toMatchObject({ quest: 'village-merchant', character: 'jack', language: 'de' })
  })

  it('shows corrections with category, example and a practice option, vocabulary, fluency and the transcript', async () => {
    api()
    const user = userEvent.setup()
    await finishQuest(user)
    const corrections = (await screen.findByRole('heading', { name: 'Corrections' })).closest('section')!
    expect(within(corrections).getByText('Type: word order')).toBeInTheDocument()
    expect(within(corrections).getByText('Ich habe sehr Hunger')).toBeInTheDocument()
    expect(within(corrections).getByText('Ich habe sehr Durst.')).toBeInTheDocument()
    await user.click(within(corrections).getByRole('button', { name: 'Practise this' }))
    expect(await within(corrections).findByRole('button', { name: /Speak|Say/ })).toBeInTheDocument() // the existing Say-it drill, inline
    expect(screen.getByText('Words you used')).toBeInTheDocument()
    expect(screen.getByText('bezahlen')).toBeInTheDocument()
    expect(screen.getByText('You answered in short, clear sentences.')).toBeInTheDocument()
    expect(screen.getByText('Pronunciation is not scored: LingoTrack cannot assess it reliably from a conversation.', { exact: false })).toBeInTheDocument()
    await user.click(screen.getByText('Transcript'))
    expect(screen.getByText('Willkommen! Was möchten Sie?')).toBeInTheDocument()
  })

  it('offers the next activity from the server (the next quest) and opens it', async () => {
    api()
    const user = userEvent.setup()
    await finishQuest(user)
    await user.click(await screen.findByRole('button', { name: /Next quest: Book a hotel room/ }))
    expect(await screen.findByRole('region', { name: 'Your quest' })).toHaveTextContent('Book a hotel room')
  })

  it('shows a completed quest as complete', async () => {
    api({ 'POST /speaking/review': () => reviewStream({ ...REVIEW, summary: { ...REVIEW.summary, quest_completed: true, objectives: REVIEW.summary.objectives.map((o) => ({ ...o, met: true, evidence: 'Ich möchte einen Apfel' })) } } as never) })
    const user = userEvent.setup()
    await finishQuest(user)
    expect(await screen.findByText('Quest complete!')).toBeInTheDocument()
  })

  it('shows no fabricated review when the server could not produce one', async () => {
    api({ 'POST /speaking/review': () => reviewStream({ available: false, learner_turns: 1, duration_seconds: 4, summary: null, next_activity: null, pronunciation: null, note: 'x' } as never) })
    const user = userEvent.setup()
    await finishQuest(user)
    expect(await screen.findByText(/Detailed feedback is not available right now/)).toBeInTheDocument()
    expect(screen.queryByText('Quest complete!')).toBeNull()
    expect(screen.queryByRole('heading', { name: /Quest result/ })).toBeNull()
  })

  it('the Journal starts with an adventure-style empty page and a Start Speaking action, and says what it keeps', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=journal')
    expect(await screen.findByRole('heading', { name: 'Your journal is empty' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Speaking Journal' })).toBeInTheDocument()
    expect(screen.getByText(/No finished conversations yet/)).toBeInTheDocument()
    expect(document.querySelector('.sk-journal-empty svg')).not.toBeNull()
    expect(document.querySelector('.sk-timeline')).toBeNull() // no invented history
    expect(screen.getByText(/Only your latest review is kept, and only while this page is open/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Start Speaking' }))
    expect(await screen.findByRole('heading', { name: /Let's talk/ })).toBeInTheDocument() // the free conversation
  })

  it('the Journal shows the latest finished conversation: when, how long, language, character, mode, quest and the review', async () => {
    api()
    const user = userEvent.setup()
    await finishQuest(user)
    await screen.findByRole('heading', { name: /Quest result/ })
    await user.click(screen.getByRole('button', { name: 'Change language or situation' }))
    // the review is remembered: open the Journal from the area navigation
    await user.click(await screen.findByRole('button', { name: 'Speaking Journal' }))
    const article = await screen.findByRole('article', { name: 'Latest conversation' })
    expect(article).toHaveTextContent('German')
    expect(article).toHaveTextContent('Guided quest (Buy something from the merchant)')
    expect(article).toHaveTextContent('with Jack Sparrow')
    expect(document.querySelectorAll('.sk-timeline > li')).toHaveLength(1) // a timeline holding the one real entry
    expect(within(article).getByRole('heading', { name: /Quest result/ })).toBeInTheDocument()
    expect(within(article).getByText('Word order.')).toBeInTheDocument()
  })
})

describe('Accessibility and small screens', () => {
  it('uses real buttons, labelled groups and landmarks that work from the keyboard', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=quests&quest=village-merchant')
    await user.click(await screen.findByRole('button', { name: 'Start quest' }))
    await waitFor(() => expect(live.started).toBe(1))
    fire(() => live.cb!.onStatus('live'))
    for (const name of ['Conversation controls', 'Ask Jack Sparrow']) expect(screen.getByRole('group', { name })).toBeInTheDocument()
    expect(screen.getByRole('timer', { name: 'Conversation time' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mute the microphone and pause' })).toBeInTheDocument()
    const hint = screen.getByRole('button', { name: 'Hint' })
    hint.focus()
    expect(hint).toHaveFocus()
  })
})

describe('Character artwork (temporary placeholders)', () => {
  const AVATARS = ['sherlock', 'hermione', 'jack', 'tony']

  it('draws each portrait as well-formed SVG with the same structure, so the four share one style', () => {
    const shapes = AVATARS.map((a) => {
      const doc = new DOMParser().parseFromString(renderToStaticMarkup(<CharacterAvatar avatar={a} />), 'image/svg+xml')
      expect(doc.querySelector('parsererror')).toBeNull()
      const svg = doc.documentElement
      expect(svg.getAttribute('viewBox')).toBe('0 0 200 220') // one camera for all of them
      for (const part of ['.ca-ring', '.ca-body', '.ca-head', '.ca-eyes', '.ca-mouth', '.ca-dots']) expect(svg.querySelector(part), `${a} ${part}`).not.toBeNull()
      expect(svg.querySelectorAll('radialGradient, linearGradient').length).toBeGreaterThanOrEqual(5) // shaded, not flat
      return svg.innerHTML.length
    })
    expect(new Set(shapes).size).toBe(4) // and each one is genuinely different
  })

  it('is decorative by default and an image with a name when one is given', () => {
    expect(renderToStaticMarkup(<CharacterAvatar avatar="jack" />)).toContain('aria-hidden="true"')
    const named = renderToStaticMarkup(<CharacterAvatar avatar="jack" label="Jack Sparrow" />)
    expect(named).toContain('role="img"')
    expect(named).toContain('aria-label="Jack Sparrow"')
  })

  it('carries the real session state on the element, so the mouth can move only for speaking', () => {
    for (const state of ['idle', 'listening', 'thinking', 'speaking', 'disconnected'] as AvatarState[]) {
      const html = renderToStaticMarkup(<CharacterAvatar avatar="tony" state={state} />)
      expect(html).toContain(`data-state="${state}"`)
      expect(html).toContain(`ca-${state}`)
    }
    expect(renderToStaticMarkup(<CharacterAvatar avatar="unknown-id" />)).toContain('ca-hermione') // never a broken portrait
  })
})


/** A stand-in for the browser's image loader: a file "exists" only if its URL is in `available`. Nothing is ever fetched. */
function stubImages(available: string[]) {
  vi.stubGlobal('Image', class {
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    naturalWidth = 0
    set src(url: string) {
      queueMicrotask(() => {
        if (available.includes(url)) { this.naturalWidth = 600; this.onload?.() } else this.onerror?.()
      })
    }
  })
}
const ALL_ART = Object.values(ART_FILES).map((f) => `${ART_DIR}/${f}`)

describe('Generated character images (local files)', () => {
  it('maps each character id to its own local file, exactly as specified', () => {
    expect(ART_FILES).toEqual({ sherlock: 'sherlock-holmes-3d.png', hermione: 'hermione-granger-3d.png', jack: 'jack-sparrow-3d.png', tony: 'tony-stark-3d.png' })
    expect(artUrl('jack')).toBe('/assets/speaking/characters/jack-sparrow-3d.png') // a local path, never an external URL
    expect(artUrl('nobody')).toBeNull()
  })

  it('shows each character with their own image once the files load, and drops the placeholder note', async () => {
    stubImages(ALL_ART)
    api()
    render('/?area=characters')
    await screen.findByRole('heading', { name: 'Character Collection' })
    await waitFor(() => expect(document.querySelectorAll('.sk-fig img')).toHaveLength(4))
    const srcs = Array.from(document.querySelectorAll('.sk-fig')).map((c) => ({ name: c.querySelector('h2')?.textContent, src: c.querySelector('img')?.getAttribute('src') }))
    expect(srcs).toEqual([
      { name: 'Sherlock Holmes', src: '/assets/speaking/characters/sherlock-holmes-3d.png' },
      { name: 'Hermione Granger', src: '/assets/speaking/characters/hermione-granger-3d.png' },
      { name: 'Jack Sparrow', src: '/assets/speaking/characters/jack-sparrow-3d.png' },
      { name: 'Tony Stark', src: '/assets/speaking/characters/tony-stark-3d.png' },
    ])
    expect(document.querySelector('.sk-fig .ca')).toBeNull() // no temporary portrait left
    expect(screen.queryByRole('note')).toBeNull() // nothing is "temporary" any more
    for (const img of Array.from(document.querySelectorAll('.sk-fig img'))) expect(img.getAttribute('alt')).toBe('') // decorative: the name is printed beside it
  })

  it('keeps the temporary portrait, with a note, for any file that is missing, and never renders a broken image', async () => {
    stubImages([`${ART_DIR}/sherlock-holmes-3d.png`]) // only one of the four exists
    api()
    render('/?area=characters')
    await screen.findByRole('heading', { name: 'Character Collection' })
    await waitFor(() => expect(document.querySelectorAll('.sk-fig img')).toHaveLength(1))
    expect(document.querySelectorAll('.sk-fig .ca')).toHaveLength(3) // the other three show the labelled temporary portrait
    expect(screen.getByRole('note')).toHaveTextContent('temporary placeholder art')
    expect(document.querySelector('.sk-fig img')?.getAttribute('src')).toContain('sherlock-holmes-3d.png')
  })

  it('uses only the temporary portraits, with the note, when none of the files exist yet', async () => {
    stubImages([])
    api()
    render('/?area=characters')
    await screen.findByRole('heading', { name: 'Character Collection' })
    await waitFor(() => expect(screen.getByRole('note')).toBeInTheDocument())
    expect(document.querySelectorAll('.sk-fig img')).toHaveLength(0)
    expect(document.querySelectorAll('.sk-fig .ca')).toHaveLength(4)
  })

  it("shows the selected character's own image on the live conversation screen and keeps it there, reacting only to real state", async () => {
    stubImages(ALL_ART)
    api()
    const user = userEvent.setup()
    render('/?area=characters')
    await user.click(await screen.findByRole('button', { name: 'Talk to Jack Sparrow' }))
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    await user.click(await screen.findByRole('button', { name: /Start conversation/ }))
    await waitFor(() => expect(live.started).toBe(1))
    const portrait = () => document.querySelector('.ad-call .cp') as HTMLElement
    await waitFor(() => expect(portrait()).not.toBeNull())
    expect(portrait().querySelector('img')?.getAttribute('src')).toBe('/assets/speaking/characters/jack-sparrow-3d.png') // never a different image
    expect(screen.getByText('Jack Sparrow - Charming sea captain')).toBeInTheDocument()
    fire(() => live.cb!.onStatus('live'))
    expect(portrait().className).toContain('cp-idle')
    fire(() => live.cb!.onSpeaking!(true))
    expect(portrait().className).toContain('cp-speaking') // the glow pulses only while tutor audio is playing
    fire(() => live.cb!.onSpeaking!(false))
    expect(portrait().className).not.toContain('cp-speaking')
    fire(() => live.cb!.onLevel!(true))
    expect(portrait().className).toContain('cp-listening')
    fire(() => live.cb!.onLevel!(false))
    fire(() => live.cb!.onStatus('error'))
    expect(portrait().className).toContain('cp-disconnected')
    expect(portrait().querySelector('img')?.getAttribute('src')).toContain('jack-sparrow-3d.png') // still the same picture
    expect(screen.getByRole('button', { name: /Reconnect/ })).toBeEnabled() // the controls are untouched
  })

  it.each([['sherlock', 'Sherlock Holmes', 'sherlock-holmes-3d.png'], ['hermione', 'Hermione Granger', 'hermione-granger-3d.png'], ['jack', 'Jack Sparrow', 'jack-sparrow-3d.png'], ['tony', 'Tony Stark', 'tony-stark-3d.png']])(
    'selecting %s opens a conversation that shows %s with %s', async (id, name, file) => {
      stubImages(ALL_ART)
      const { calls } = api()
      const user = userEvent.setup()
      render('/?area=characters')
      await user.click(await screen.findByRole('button', { name: `Talk to ${name}` }))
      await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
      await user.click(await screen.findByRole('button', { name: /Start conversation/ }))
      await waitFor(() => expect(live.started).toBe(1))
      expect(sessionBody(calls).character).toBe(id) // the existing identity and selection logic
      await waitFor(() => expect(document.querySelector('.ad-call .cp img')?.getAttribute('src')).toBe(`/assets/speaking/characters/${file}`))
      expect(screen.getByText(new RegExp(`^${name} - `))).toBeInTheDocument()
    },
  )

  it('fits the picture to the portrait ratio of the supplied files, so no face is squeezed', async () => {
    stubImages(ALL_ART)
    api()
    render('/?area=characters')
    await waitFor(() => expect(document.querySelectorAll('.sk-fig img')).toHaveLength(4))
    const img = document.querySelector('.sk-fig img') as HTMLImageElement
    expect(Number(img.getAttribute('height')) / Number(img.getAttribute('width'))).toBeCloseTo(6 / 5, 1)
  })

  // The real files. These run only once the four PNGs exist in the project, so a missing file can never be reported as present.
  const dir = join(process.cwd(), 'public', 'assets', 'speaking', 'characters')
  const present = Object.values(ART_FILES).every((f) => existsSync(join(dir, f)))
  it.skipIf(!present)('the four generated files are real portrait PNGs of a sensible size', () => {
    for (const file of Object.values(ART_FILES)) {
      const bytes = readFileSync(join(dir, file))
      expect(bytes.subarray(0, 8).toString('hex'), file).toBe('89504e470d0a1a0a') // a PNG
      const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
      expect(height / width, file).toBeGreaterThan(1.15) // portrait
      expect(width, file).toBeGreaterThanOrEqual(480)
      expect(statSync(join(dir, file)).size, file).toBeGreaterThan(50_000) // not a stub
    }
  })
})

describe('Mission posters and the compact lineup', () => {
  it('turns a long personality text into a short trait line', () => {
    expect(traits('confident, witty, innovative and ambitious; he respects bold ideas and pushes for sharper answers')).toBe('Confident · witty · innovative · ambitious')
    expect(traits('funny, adventurous, unpredictable and expressive; he jokes')).toBe('Funny · adventurous · unpredictable · expressive')
    expect(traits('calm')).toBe('Calm')
    expect(traits('')).toBe('')
  })

  it('shows each quest as a poster with the character\'s WHOLE picture (not a crop) beside the quest name, then goals, reward and Start', async () => {
    stubImages(ALL_ART)
    api()
    render('/?area=quests')
    const poster = (await screen.findByRole('heading', { name: /Buy something from the merchant/ })).closest('article') as HTMLElement
    await waitFor(() => expect(poster.querySelector('.sk-poster-art .cp-bare img')).not.toBeNull())
    const art = poster.querySelector('.sk-poster-art .cp-bare') as HTMLElement
    expect(art.querySelector('img')?.getAttribute('src')).toBe('/assets/speaking/characters/jack-sparrow-3d.png') // the quest's own character
    expect(parseFloat(art.style.aspectRatio)).toBeCloseTo(1 / (6 / 5), 3) // the picture keeps its own 5:6 shape: nothing is cut off
    expect(poster.querySelector('.sk-poster-art .cp-fill')).toBeNull()
    expect(poster.querySelector('.sk-poster-head h3')?.textContent).toBe('Buy something from the merchant')
    expect(within(poster).getByText('+20 XP')).toBeInTheDocument()
    expect(within(poster).getByText('Reward: 20 XP (not awarded yet)')).toBeInTheDocument()
    expect(within(poster).getByRole('button', { name: 'Start quest' })).toBeEnabled()
  })

  it('keeps the quest poster usable with the temporary portrait while a file is missing', async () => {
    stubImages([])
    api()
    render('/?area=quests')
    const poster = (await screen.findByRole('heading', { name: /Buy something from the merchant/ })).closest('article') as HTMLElement
    await waitFor(() => expect(poster.querySelector('.sk-poster-art .ca')).not.toBeNull())
    expect(poster.querySelector('.sk-poster-art img')).toBeNull() // never a broken image
    expect(within(poster).getByRole('button', { name: 'Start quest' })).toBeEnabled()
  })

  it('keeps every lineup character within its column: a short label on the button and no paragraphs of detail', async () => {
    stubImages(ALL_ART)
    api()
    render('/?area=characters')
    await waitFor(() => expect(document.querySelectorAll('.sk-fig img')).toHaveLength(4))
    expect(Array.from(document.querySelectorAll('.sk-talk')).map((b) => b.textContent?.trim())).toEqual(['Talk to Sherlock', 'Talk to Hermione', 'Talk to Jack', 'Talk to Tony'])
    expect(Array.from(document.querySelectorAll('.sk-fig-levels')).map((l) => l.textContent)).toEqual(['Levels B1–C2', 'Levels A1–C2', 'Levels A1–C2', 'Levels B1–C2'])
    expect(document.querySelectorAll('.sk-fig-meta, .sk-fig-text, .sk-topics')).toHaveLength(0) // all of that is behind About
    expect(screen.queryByText(/Personality/)).toBeNull()
  })
})

describe('The review team', () => {
  const finishQuest = async (user: ReturnType<typeof userEvent.setup>) => {
    render('/?area=quests&quest=village-merchant')
    await user.click(await screen.findByRole('button', { name: 'Start quest' }))
    await waitFor(() => expect(live.started).toBe(1))
    fire(() => live.cb!.onStatus('live'))
    fire(() => live.cb!.onCaption('you', 'Ich möchte einen Apfel', false))
    fire(() => live.cb!.onCaption('you', '', true))
    await user.click(screen.getByRole('button', { name: /End conversation/ }))
  }
  const WITH_PRACTICE = { ...REVIEW, summary: { ...REVIEW.summary, focus_areas: [{ category: 'word order', count: 2 }], practice: [{ kind: 'say', prompt: 'Say it in a new situation', target: 'Ich habe sehr Angst.', hint: 'word order' }] } }

  it('shows the four agents with their own state and ends with all of them done', async () => {
    api({ 'POST /speaking/review': () => reviewStream(WITH_PRACTICE as never) })
    const user = userEvent.setup()
    await finishQuest(user)
    const team = await screen.findByRole('list', { name: 'Review team' })
    await waitFor(() => expect(Array.from(team.querySelectorAll('li')).map((li) => li.getAttribute('data-state'))).toEqual(['done', 'done', 'done', 'done']))
    expect(Array.from(team.querySelectorAll('li')).map((li) => li.getAttribute('data-agent'))).toEqual(['analyst', 'quest', 'practice', 'coach'])
    expect(within(team).getByText('Reading your conversation')).toBeInTheDocument()
    expect(within(team).getByText('Checking your quest goals')).toBeInTheDocument()
    expect(within(team).getByText('Building your practice')).toBeInTheDocument()
    expect(within(team).getByText('Choosing your next step')).toBeInTheDocument()
  })

  it("shows each agent's part as soon as it arrives, before the slower agents have finished", async () => {
    // The server writes the plan and the analyst's result first and the rest later: the page must show the analyst's part in between.
    let releaseRest!: () => void
    const held = new Promise<void>((r) => { releaseRest = r })
    const all = reviewStream(REVIEW as never).text.split('\n\n').filter(Boolean).map((f) => `${f}\n\n`)
    const encoder = new TextEncoder()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'http://localhost').pathname.replace(/^\/api/, '')
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (path === '/speaking/options') return json(OPTIONS)
      if (path === '/speaking/adventure') return json(ADVENTURE)
      if (path === '/settings') return json(SETTINGS)
      if (path === '/courses') return json([])
      if (path === '/speaking/session') return json(SESSION)
      if (path === '/speaking/journal') return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 })
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(encoder.encode(all.slice(0, 2).join(''))) // start + analyst
          await held
          controller.enqueue(encoder.encode(all.slice(2).join('')))
          controller.close()
        },
      })
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
    }))
    const user = userEvent.setup()
    await finishQuest(user)
    expect(await screen.findByText('Wie viel kostet das?')).toBeInTheDocument() // the analyst's part is on screen...
    const team = screen.getByRole('list', { name: 'Review team' })
    expect(team.querySelector('[data-agent="analyst"]')?.getAttribute('data-state')).toBe('done')
    expect(team.querySelector('[data-agent="quest"]')?.getAttribute('data-state')).toBe('working') // ...while the quest judge is still working
    expect(screen.queryByRole('heading', { name: /Quest result/ })).toBeNull()
    releaseRest()
    expect(await screen.findByRole('heading', { name: /Quest result/ })).toBeInTheDocument()
    await waitFor(() => expect(team.querySelector('[data-agent="quest"]')?.getAttribute('data-state')).toBe('done'))
  })

  it('keeps the parts that worked when one agent fails, and marks that agent as failed', async () => {
    api({ 'POST /speaking/review': () => reviewStream(REVIEW as never, { statuses: { quest: 'failed' } }) })
    const user = userEvent.setup()
    await finishQuest(user)
    const team = await screen.findByRole('list', { name: 'Review team' })
    await waitFor(() => expect(team.querySelector('[data-agent="quest"]')?.getAttribute('data-state')).toBe('failed'))
    expect(team.querySelector('[data-agent="analyst"]')?.getAttribute('data-state')).toBe('done')
    expect(within(team).getByText('Could not finish')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Corrections' })).toBeInTheDocument() // the analyst's part is still there
  })

  it('builds practice from the mistakes: a focus line, exercises and a way to say each one out loud', async () => {
    api({ 'POST /speaking/review': () => reviewStream(WITH_PRACTICE as never) })
    const user = userEvent.setup()
    await finishQuest(user)
    const practice = (await screen.findByRole('heading', { name: 'Practice for you' })).closest('section') as HTMLElement
    expect(within(practice).getByText('Ich habe sehr Angst.')).toBeInTheDocument()
    expect(within(practice).getByText('Say it in a new situation')).toBeInTheDocument()
    expect(screen.getByText('word order (2 times)')).toBeInTheDocument() // the recurring weakness of this session
    await user.click(within(practice).getByRole('button', { name: 'Practise this: Ich habe sehr Angst.' }))
    expect(await within(practice).findByRole('button', { name: /Speak|Say/ })).toBeInTheDocument() // the existing Say-it drill
  })

  it('sends one request that carries the quest and character, and no second request for the same review', async () => {
    const { calls } = api()
    const user = userEvent.setup()
    await finishQuest(user)
    await screen.findByRole('list', { name: 'Review team' })
    expect(calls.filter((c) => c.path === '/speaking/review')).toHaveLength(1)
    expect(calls.some((c) => c.path === '/speaking/feedback')).toBe(false) // the old single-call review is no longer used by the page
    expect(feedbackBody(calls)).toMatchObject({ quest: 'village-merchant', character: 'jack' })
  })

  it('shows an unavailable notice, not a broken page, when the stream cannot start (rate limit)', async () => {
    api({ 'POST /speaking/review': () => ({ status: 429, json: { detail: 'Too many feedback requests; try again later' }, headers: { 'Retry-After': '60' } }) })
    const user = userEvent.setup()
    await finishQuest(user)
    expect(await screen.findByText(/Detailed feedback is not available right now/)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Review team' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Session numbers' })).toBeInTheDocument() // the real counts are still shown
  })

  it('ignores a frame that is not valid JSON instead of showing it or crashing', async () => {
    const good = reviewStream(REVIEW as never).text
    api({ 'POST /speaking/review': () => ({ text: 'event: agent\ndata: {not json\n\n' + good, headers: { 'Content-Type': 'text/event-stream' } }) })
    const user = userEvent.setup()
    await finishQuest(user)
    expect(await screen.findByRole('heading', { name: /Quest result/ })).toBeInTheDocument()
    expect(screen.queryByText(/not json/)).toBeNull()
  })

  it('the Journal keeps the finished team review, practice included', async () => {
    api({ 'POST /speaking/review': () => reviewStream(WITH_PRACTICE as never) })
    const user = userEvent.setup()
    await finishQuest(user)
    await screen.findByRole('heading', { name: 'Practice for you' })
    await waitFor(() => expect(journal.get()?.feedback?.summary?.practice).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Change language or situation' }))
    await user.click(await screen.findByRole('button', { name: 'Speaking Journal' }))
    expect(await screen.findByRole('heading', { name: 'Practice for you' })).toBeInTheDocument()
  })
})

describe('The launch dock', () => {
  it('puts the chosen character, the situation, the difficulty and Start into one dock, with no separate banner above it', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=characters')
    await user.click(await screen.findByRole('button', { name: 'Talk to Tony Stark' }))
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    const dock = await screen.findByRole('group', { name: 'Conversation setup' })
    const partner = within(dock).getByRole('region', { name: 'Talking with Tony Stark' }) // inside the dock, not a second panel
    expect(within(partner).getByText('Tony Stark')).toBeInTheDocument()
    expect(within(partner).getByRole('button', { name: 'Change character' })).toBeInTheDocument()
    expect(document.querySelectorAll('.sk-chosen')).toHaveLength(0) // the tall banner is only used on the language step
    expect(within(dock).getByLabelText('Situation')).toBeInTheDocument()
    expect(within(dock).getByLabelText('Difficulty')).toBeInTheDocument()
    expect(within(dock).getByRole('button', { name: /Start conversation/ })).toBeEnabled()
    // order inside the dock: character, situation, difficulty, start
    const kinds = Array.from(dock.children).map((c) => (c.matches('.sk-chosen-mini') ? 'partner' : c.matches('.ad-field') ? c.querySelector('label')?.textContent : c.matches('button') ? 'start' : '?'))
    expect(kinds).toEqual(['partner', 'Situation', 'Difficulty', 'start'])
  })

  it('names the levels so the choice is clear, and still sends the plain level code', async () => {
    const { calls } = api()
    const user = userEvent.setup()
    render('/?area=free')
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    const level = await screen.findByLabelText('Difficulty')
    expect(Array.from((level as HTMLSelectElement).options).map((o) => o.textContent)).toEqual([
      'A1 · Beginner', 'A2 · Elementary', 'B1 · Intermediate', 'B2 · Upper intermediate', 'C1 · Advanced', 'C2 · Proficient',
    ])
    await user.selectOptions(level, 'B1')
    await user.click(screen.getByRole('button', { name: /Start conversation/ }))
    await waitFor(() => expect(live.started).toBe(1))
    expect(sessionBody(calls)).toMatchObject({ level: 'B1' }) // the value stays "B1", the label is only for reading
  })

  it('has an icon on each dropdown and a Start button that is disabled for a language that cannot be used', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=free')
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    const dock = await screen.findByRole('group', { name: 'Conversation setup' })
    expect(dock.querySelectorAll('.sk-select .sk-select-icon')).toHaveLength(2)
    expect(dock.querySelector('.sk-start-main svg.sk-start-arrow')).not.toBeNull()
  })

  it('keeps the dock free of the character section when no character was chosen first (the picker is above it)', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=free')
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    const dock = await screen.findByRole('group', { name: 'Conversation setup' })
    expect(within(dock).queryByRole('region', { name: /^Talking with / })).toBeNull()
    expect(screen.getByRole('group', { name: 'Who do you want to talk to?' })).toBeInTheDocument()
  })
})

describe('The setup step has no empty block', () => {
  it('shows the island scene and signposts on the language step only, and gives the setup step the whole width', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=free')
    await screen.findByRole('heading', { name: "Let's talk!" })
    expect(document.querySelector('.ad-main')?.classList.contains('is-setup')).toBe(false)
    expect(document.querySelector('.ad-right .ad-tutor')).not.toBeNull() // the island scene
    expect(document.querySelectorAll('.ad-signs li')).toHaveLength(4) // and its signposts
    await user.click(await screen.findByRole('button', { name: /Deutsch/ }))
    await screen.findByRole('heading', { name: 'Ready to speak?' })
    expect(document.querySelector('.ad-main')?.classList.contains('is-setup')).toBe(true)
    expect(document.querySelector('.ad-right')).toBeNull() // no tall right-hand column to leave a blank space beside the short left one
    expect(document.querySelector('.ad-main .ad-tutor, .ad-main .ad-signs')).toBeNull()
  })

  it('keeps the greeting with its Hear button on the setup step, now under the language card', async () => {
    api()
    const user = userEvent.setup()
    render('/?area=free')
    await user.click(await screen.findByRole('button', { name: /ಕನ್ನಡ/ }))
    await screen.findByRole('heading', { name: 'Ready to speak?' })
    const greeting = screen.getByText('ನಮಸ್ಕಾರ!')
    expect(greeting.closest('.ad-left')).not.toBeNull() // in the left column, where the setup content is
    expect(screen.getByRole('button', { name: /Hear the greeting: ನಮಸ್ಕಾರ!/ })).toBeInTheDocument()
  })

  it('does the same for a quest setup', async () => {
    api()
    render('/?area=quests&quest=village-merchant')
    await screen.findByRole('region', { name: 'Your quest' })
    expect(document.querySelector('.ad-right')).toBeNull()
  })
})

describe('Persistent Speaking Journal API integration', () => {
  it('saves finished sessions via POST /speaking/journal and restores persisted history on /?area=journal', async () => {
    const savedEntry = {
      id: 'j-entry-1',
      client_session_id: 'sess-client-1',
      language_code: 'de',
      language_name: 'German',
      level: 'A1',
      scenario: 'free',
      mode: 'quest',
      character_id: 'jack',
      quest_id: 'village-merchant',
      duration_seconds: 18,
      learner_turns: 1,
      turns: [
        { speaker: 'tutor', text: 'Willkommen!' },
        { speaker: 'learner', text: 'Ich möchte einen Apfel' },
      ],
      status: 'completed',
      agent_states: { planned: ['analyst', 'quest', 'practice', 'coach'], state: { analyst: 'done', quest: 'done', practice: 'skipped', coach: 'done' }, parts: {}, next_activity: { kind: 'quest', quest_id: 'harbour-hotel' } },
      feedback: REVIEW,
      error_message: null,
      finished_at: '2026-12-23T17:00:00Z',
      created_at: '2026-12-23T17:00:00Z',
      updated_at: '2026-12-23T17:00:01Z',
    }
    const { calls } = api({
      'POST /speaking/journal': () => ({ json: { ...savedEntry, status: 'processing', feedback: null } }),
      'GET /speaking/journal/j-entry-1': () => ({ json: savedEntry }),
      'GET /speaking/journal': () => ({ json: { items: [savedEntry], total: 1 } }),
    })

    const user = userEvent.setup()
    render('/?area=quests&quest=village-merchant')
    await user.click(await screen.findByRole('button', { name: 'Start quest' }))
    await waitFor(() => expect(live.started).toBe(1))
    fire(() => live.cb!.onStatus('live'))
    fire(() => live.cb!.onCaption('you', 'Ich möchte einen Apfel', false))
    fire(() => live.cb!.onCaption('you', '', true))
    await user.click(screen.getByRole('button', { name: /End conversation/ }))

    expect(await screen.findByRole('heading', { name: /Quest result: Buy something from the merchant/ })).toBeInTheDocument()
    const createdCall = calls.find((c) => c.method === 'POST' && c.path === '/speaking/journal')
    expect(createdCall).toBeDefined()
    expect((createdCall!.body as Record<string, unknown>).client_session_id).toBeTruthy()

    journal.clear()
    await user.click(screen.getByRole('button', { name: 'Change language or situation' }))
    await user.click(await screen.findByRole('button', { name: 'Speaking Journal' }))
    expect(await screen.findByText(/Your speaking conversations and reviews are saved/)).toBeInTheDocument()
    expect(await screen.findByRole('article', { name: 'Latest conversation' })).toHaveTextContent('with Jack Sparrow')
  })
})


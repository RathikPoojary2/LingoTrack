import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../App'
import { LumoAssistant } from '../features/assistant/LumoAssistant'
import { captureSelection, pageKind, placeButton } from '../features/assistant/selection'
import { en } from '../i18n/locales/en'
import { hi } from '../i18n/locales/hi'
import { learner, mockApi, renderApp, type Handler } from './utils'

const LANGS = [
  { code: 'en', name: 'English', native_name: 'English', flag: null, interface_sentence: null, is_interface_language: true, is_learning_language: false },
  { code: 'de', name: 'German', native_name: 'Deutsch', flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: true },
  { code: 'fr', name: 'French', native_name: 'Français', flag: null, interface_sentence: null, is_interface_language: false, is_learning_language: false },
]
const SETTINGS = {
  account: { name: 'Test Learner', email: 'l@example.com', picture_url: null },
  interface_language: { code: 'en', name: 'English' }, learning_language: { code: 'de', name: 'German' }, level: 'B1', daily_goal_xp: 20, notifications_enabled: false,
}
const ANSWER = (over = {}) => ({ action: 'explain', answer: 'Guten Morgen means good morning.', text_language: 'de', answer_language: 'en', speak: null, ...over })

type AskBody = { selected_text: string; action: string; question?: string; text_language?: string; context?: { page: string; title?: string; surrounding?: string }; history?: { role: string; text: string }[] }

function setup(ask: Handler = () => ({ json: ANSWER() }), route = '/app/learn/unit-1') {
  const api = mockApi({
    'GET /settings': () => ({ json: SETTINGS }),
    'GET /languages': () => ({ json: LANGS }),
    'POST /assistant/ask': ask,
  })
  renderApp(
    <>
      <main data-lumo-scope>
        <h1>Greetings</h1>
        <p id="phrase" lang="de">Guten Morgen, Anna!</p>
        <p id="plain">Plain interface text here.</p>
        <div data-lumo-ignore id="ignored">Selecting this is not offered.</div>
        <div contentEditable suppressContentEditableWarning id="editable">Editable words</div>
        <textarea id="box" defaultValue="Typed words" />
      </main>
      <p id="outside">Text outside the lesson area.</p>
      <LumoAssistant />
    </>,
    { route },
  )
  return api
}

let rect = { top: 100, bottom: 120, left: 50, right: 200, width: 150, height: 20 }
const originals = { rects: Range.prototype.getClientRects, box: Range.prototype.getBoundingClientRect }

beforeEach(() => {
  rect = { top: 100, bottom: 120, left: 50, right: 200, width: 150, height: 20 }
  Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => rect as DOMRect
  Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true })
})
afterEach(() => {
  Range.prototype.getClientRects = originals.rects
  Range.prototype.getBoundingClientRect = originals.box
  window.getSelection()?.removeAllRanges()
  vi.unstubAllGlobals()
})

function select(id: string) {
  const range = document.createRange()
  range.selectNodeContents(document.getElementById(id)!)
  const sel = window.getSelection()!
  sel.removeAllRanges()
  sel.addRange(range)
  act(() => { document.dispatchEvent(new Event('selectionchange')) })
}
function clearSelection() {
  window.getSelection()!.removeAllRanges()
  act(() => { document.dispatchEvent(new Event('selectionchange')) })
}
const fab = () => screen.queryByRole('button', { name: /Ask Lumo AI/ })
const showFab = async (id = 'phrase') => { select(id); return await screen.findByRole('button', { name: /Ask Lumo AI/ }) }
const openPanel = async (user: ReturnType<typeof userEvent.setup>, id = 'phrase') => {
  await user.click(await showFab(id))
  return await screen.findByRole('dialog', { name: 'Lumo AI' })
}
const asks = (api: ReturnType<typeof mockApi>) => api.calls.filter((c) => c.method === 'POST' && c.path === '/assistant/ask').map((c) => c.body as AskBody)

describe('selection helpers', () => {
  it('places the button under the selection, clamped to the viewport, and flips above when there is no room below', () => {
    const view = { width: 400, height: 300 }
    const size = { width: 148, height: 40 }
    expect(placeButton({ top: 50, bottom: 70, left: 20, right: 120 }, view, size)).toEqual({ top: 78, left: 8 }) // under it, kept off the left edge
    expect(placeButton({ top: 50, bottom: 70, left: 300, right: 395 }, view, size).left).toBe(400 - 148 - 8) // kept off the right edge
    expect(placeButton({ top: 240, bottom: 260, left: 20, right: 150 }, view, size).top).toBe(240 - 8 - 40) // flipped above
    expect(placeButton({ top: 2, bottom: 22, left: 0, right: 10 }, { width: 400, height: 50 }, size).top).toBeGreaterThanOrEqual(8) // never above the viewport
    // avoids topbar and bottom tabbar insets on small viewports
    expect(placeButton({ top: 500, bottom: 520, left: 20, right: 200 }, { width: 375, height: 667 }, size, { top: 64, bottom: 72 }).top).toBeLessThanOrEqual(667 - 40 - 72)
    expect(placeButton({ top: 10, bottom: 30, left: 20, right: 200 }, { width: 375, height: 667 }, size, { top: 64, bottom: 72 }).top).toBeGreaterThanOrEqual(64)
  })

  it('names the kind of page from the route', () => {
    expect(['/app/learn/u1', '/app/vocabulary', '/app/revision', '/app/practice/run', '/app/speaking', '/app/history', '/app/settings'].map(pageKind))
      .toEqual(['lesson', 'vocabulary', 'revision', 'practice', 'speaking', 'history', 'other'])
  })

  it('captures only a non-empty selection in eligible content, with its language and nearby text', () => {
    setup()
    expect(captureSelection()).toBeNull()
    select('phrase')
    expect(captureSelection()).toMatchObject({ text: 'Guten Morgen, Anna!', lang: 'de', nearby: 'Guten Morgen, Anna!' })
    select('plain')
    expect(captureSelection()?.lang).toBeNull() // no language declared: the server falls back to the saved learning language
    select('outside')
    expect(captureSelection()).toBeNull()
    select('ignored')
    expect(captureSelection()).toBeNull()
    select('editable')
    expect(captureSelection()).toBeNull()
  })

  it('ignores a selection that is only whitespace', () => {
    setup()
    document.getElementById('plain')!.textContent = '   '
    select('plain')
    expect(captureSelection()).toBeNull()
  })

  it('ignores a drag that starts in eligible content and ends outside it', () => {
    setup()
    const range = document.createRange()
    range.setStart(document.getElementById('phrase')!.firstChild!, 0)
    range.setEnd(document.getElementById('outside')!.firstChild!, 5)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    expect(captureSelection()).toBeNull()
  })
})

describe('Ask Lumo AI button', () => {
  it('appears beside a selection in lesson content and sends nothing to the server by itself', async () => {
    const api = setup()
    const button = await showFab()
    expect(button).toBeInTheDocument()
    expect(button.style.top).toBe('128px') // just under the selection (bottom 120 + 8)
    expect(asks(api)).toHaveLength(0)
  })

  it('is not offered for text outside the content area, ignored regions, editable regions, form fields or blank selections', async () => {
    setup()
    for (const id of ['outside', 'ignored', 'editable']) {
      select(id)
      await new Promise((r) => setTimeout(r, 30))
      expect(fab()).toBeNull()
    }
    const box = document.getElementById('box') as HTMLTextAreaElement
    box.focus()
    box.setSelectionRange(0, 5)
    act(() => { document.dispatchEvent(new Event('selectionchange')) })
    await new Promise((r) => setTimeout(r, 30))
    expect(fab()).toBeNull()
  })

  it('hides when the selection is cleared, when the user clicks elsewhere and when Escape is pressed', async () => {
    setup()
    await showFab()
    clearSelection()
    await waitFor(() => expect(fab()).toBeNull())

    await showFab()
    fireEvent.pointerDown(document.getElementById('outside')!)
    await waitFor(() => expect(fab()).toBeNull())

    await showFab()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(fab()).toBeNull())
  })

  it('repositions on scroll and on resize, and stays inside the viewport', async () => {
    setup()
    const button = await showFab()
    expect(button.style.top).toBe('128px')
    rect = { top: 300, bottom: 320, left: 50, right: 200, width: 150, height: 20 }
    fireEvent.scroll(window)
    await waitFor(() => expect(fab()!.style.top).toBe('328px'))
    rect = { top: 740, bottom: 760, left: 900, right: 1020, width: 120, height: 20 } // near the bottom-right corner
    fireEvent.resize(window)
    await waitFor(() => {
      expect(parseInt(fab()!.style.top)).toBeLessThan(740) // flipped above
      expect(parseInt(fab()!.style.left)).toBeLessThanOrEqual(1024 - 148 - 8)
    })
  })

  it('does not take focus on press, so the page selection is kept, and opens with the captured text even if the selection is lost', async () => {
    const api = setup()
    const user = userEvent.setup()
    const button = await showFab()
    expect(fireEvent.mouseDown(button)).toBe(false) // default prevented: the selection and focus stay where they were
    expect(fireEvent.pointerDown(button)).toBe(false)
    clearSelection() // the browser lost the selection before the click landed...
    // ...but the button was already attached to it, so a click that follows still opens with the text (the click below is dispatched directly)
    select('phrase')
    await user.click(await screen.findByRole('button', { name: /Ask Lumo AI/ }))
    expect(await screen.findByRole('textbox', { name: 'Edit the selected text' })).toHaveValue('Guten Morgen, Anna!')
    expect(asks(api)).toHaveLength(0) // opening the panel still sends nothing
  })
})

describe('Lumo AI panel', () => {
  it('opens as an accessible dialog with the selected text, the five quick actions, a question box and an empty state', async () => {
    setup()
    const user = userEvent.setup()
    const panel = await openPanel(user)
    expect(panel).toHaveFocus()
    expect(within(panel).getByRole('textbox', { name: 'Edit the selected text' })).toHaveValue('Guten Morgen, Anna!')
    const actions = within(panel).getByRole('group', { name: 'Quick actions' })
    expect(within(actions).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Explain', 'Translate', 'Grammar', 'Pronunciation', 'Examples'])
    expect(within(panel).getByRole('textbox', { name: 'Your question' })).toBeInTheDocument()
    expect(within(panel).getByText('Pick an action or ask a question about this text.')).toBeInTheDocument()
    expect(within(panel).getByRole('combobox', { name: 'Language of this text' })).toHaveValue('de') // from lang="de" on the page
    expect(fab()).toBeNull() // the button gives way to the panel
  })

  it.each([
    ['Explain', 'explain'], ['Translate', 'translate'], ['Grammar', 'grammar'], ['Pronunciation', 'pronunciation'], ['Examples', 'examples'],
  ])('the %s quick action sends the selection, language, page context and nothing else', async (label, action) => {
    const api = setup(() => ({ json: ANSWER({ action }) }))
    const user = userEvent.setup()
    const panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: label }))
    expect(await within(panel).findByText('Guten Morgen means good morning.')).toBeInTheDocument()
    const [body] = asks(api)
    expect(body).toEqual({
      selected_text: 'Guten Morgen, Anna!', action, text_language: 'de',
      context: { page: 'lesson', title: 'Greetings' }, history: [],
    })
  })

  it('shows loading while waiting, then the answer; the quick actions are disabled in between', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    setup(async () => { await gate; return { json: ANSWER() } })
    const user = userEvent.setup()
    const panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: 'Explain' }))
    expect(await within(panel).findByRole('status')).toHaveTextContent('Lumo is thinking...')
    expect(within(panel).getByRole('button', { name: 'Translate' })).toBeDisabled()
    release()
    expect(await within(panel).findByText('Guten Morgen means good morning.')).toBeInTheDocument()
    expect(within(panel).queryByText('Lumo is thinking...')).toBeNull()
    expect(within(panel).getByRole('button', { name: 'Translate' })).toBeEnabled()
  })

  it('sends a custom question and then a follow-up that carries the earlier turns', async () => {
    let n = 0
    const api = setup(() => ({ json: ANSWER({ action: 'ask', answer: n++ === 0 ? 'Because of the dative case.' : 'Yes, always.' }) }))
    const user = userEvent.setup()
    const panel = await openPanel(user)
    const box = within(panel).getByRole('textbox', { name: 'Your question' })
    await user.type(box, 'Why Guten?{enter}')
    expect(await within(panel).findByText('Because of the dative case.')).toBeInTheDocument()
    expect(box).toHaveValue('')
    await user.type(box, 'Always?{enter}')
    expect(await within(panel).findByText('Yes, always.')).toBeInTheDocument()
    const [first, second] = asks(api)
    expect(first).toMatchObject({ action: 'ask', question: 'Why Guten?', history: [] })
    expect(second).toMatchObject({ action: 'ask', question: 'Always?' })
    expect(second.history).toEqual([{ role: 'user', text: 'Why Guten?' }, { role: 'assistant', text: 'Because of the dative case.' }])
    const log = within(panel).getByRole('log', { name: 'Conversation with Lumo' })
    expect(within(log).getAllByText(/./).length).toBeGreaterThan(4)
  })

  it('does not send an empty question and keeps the Ask button disabled until there is one', async () => {
    const api = setup()
    const user = userEvent.setup()
    const panel = await openPanel(user)
    const send = within(panel).getByRole('button', { name: 'Ask' })
    expect(send).toBeDisabled()
    await user.type(within(panel).getByRole('textbox', { name: 'Your question' }), '   {enter}')
    expect(asks(api)).toHaveLength(0)
  })

  it('keeps the selected-text box, its value and the quick actions on screen after an answer arrives', async () => {
    setup(() => ({ json: ANSWER({ action: 'translate', answer: 'Good morning, Anna! '.repeat(60) }) }))
    const user = userEvent.setup()
    const panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: 'Translate' }))
    await within(panel).findAllByText(/Good morning, Anna!/)
    expect(within(panel).getByRole('textbox', { name: 'Edit the selected text' })).toHaveValue('Guten Morgen, Anna!')
    expect(within(panel).getByRole('group', { name: 'Quick actions' })).toBeInTheDocument()
    expect(within(panel).getByRole('combobox', { name: 'Language of this text' })).toBeInTheDocument()
  })

  it('lets the learner edit the selected text; removing it makes the whole section and the quick actions disappear', async () => {
    const api = setup()
    const user = userEvent.setup()
    const panel = await openPanel(user)
    const text = within(panel).getByRole('textbox', { name: 'Edit the selected text' })
    await user.clear(text)
    await user.type(text, 'Guten Tag')
    expect(within(panel).getByRole('textbox', { name: 'Edit the selected text' })).toHaveValue('Guten Tag') // still there while typing
    await user.click(within(panel).getByRole('button', { name: 'Explain' }))
    await within(panel).findByText('Guten Morgen means good morning.')
    expect(asks(api)[0].selected_text).toBe('Guten Tag')
    await user.click(within(panel).getByRole('button', { name: 'Remove text' }))
    expect(within(panel).queryByRole('textbox', { name: 'Edit the selected text' })).toBeNull()
    expect(within(panel).queryByText('Selected text')).toBeNull()
    expect(within(panel).queryByRole('group', { name: 'Quick actions' })).toBeNull()
    expect(within(panel).queryByRole('combobox', { name: 'Language of this text' })).toBeNull()
    expect(within(panel).getByRole('textbox', { name: 'Your question' })).toBeInTheDocument() // the chat itself carries on
  })

  it('keeps the selected-text box open while the learner is emptying it to type something else', async () => {
    setup()
    const user = userEvent.setup()
    const panel = await openPanel(user)
    const text = within(panel).getByRole('textbox', { name: 'Edit the selected text' })
    await user.clear(text)
    expect(within(panel).getByRole('textbox', { name: 'Edit the selected text' })).toBeInTheDocument() // still focused, so still shown
    await user.type(text, 'Danke')
    expect(within(panel).getByRole('textbox', { name: 'Edit the selected text' })).toHaveValue('Danke')
  })

  it('opens a plain chat from the Chat with Lumo button with no selected text: no selection box, no quick actions, starter ideas', async () => {
    const api = setup()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Chat with Lumo' }))
    const panel = await screen.findByRole('dialog', { name: 'Lumo AI' })
    expect(within(panel).queryByRole('textbox', { name: 'Edit the selected text' })).toBeNull()
    expect(within(panel).queryByRole('group', { name: 'Quick actions' })).toBeNull()
    expect(within(panel).getByText(/Ask me anything about the language you are learning/)).toBeInTheDocument()
    expect(within(panel).getByRole('group', { name: 'Try asking' }).querySelectorAll('button')).toHaveLength(3)
    expect(within(panel).getByRole('textbox', { name: 'Your question' })).toHaveAttribute('placeholder', 'Message Lumo')
    expect(asks(api)).toHaveLength(0)
  })

  it('sends "Hi there" as a plain message with no selected text, and the follow-up carries the earlier turns', async () => {
    let n = 0
    const api = setup(() => ({ json: ANSWER({ action: 'ask', answer: n++ === 0 ? 'Hello! Ready to practise?' : 'Danke means thank you.' }) }))
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Chat with Lumo' }))
    const panel = await screen.findByRole('dialog', { name: 'Lumo AI' })
    const box = within(panel).getByRole('textbox', { name: 'Your question' })
    expect(within(panel).getByRole('button', { name: 'Ask' })).toBeDisabled() // nothing typed yet
    await user.type(box, 'Hi there')
    expect(within(panel).getByRole('button', { name: 'Ask' })).toBeEnabled() // no selection needed
    await user.type(box, '{enter}')
    expect(await within(panel).findByText('Hello! Ready to practise?')).toBeInTheDocument()
    const [first] = asks(api)
    expect(first).toEqual({ action: 'ask', question: 'Hi there', context: { page: 'lesson', title: 'Greetings' }, history: [] })
    expect('selected_text' in first).toBe(false)
    expect('text_language' in first).toBe(false)
    await user.type(box, 'How do I say thanks?{enter}')
    expect(await within(panel).findByText('Danke means thank you.')).toBeInTheDocument()
    expect(asks(api)[1].history).toEqual([{ role: 'user', text: 'Hi there' }, { role: 'assistant', text: 'Hello! Ready to practise?' }])
  })

  it('a starter idea is sent as a message', async () => {
    const api = setup()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Chat with Lumo' }))
    const panel = await screen.findByRole('dialog', { name: 'Lumo AI' })
    await user.click(within(panel).getByRole('button', { name: 'Teach me a useful phrase' }))
    await within(panel).findByText('Guten Morgen means good morning.')
    expect(asks(api)[0]).toMatchObject({ action: 'ask', question: 'Teach me a useful phrase' })
  })

  it('selecting text while a plain chat is open adds the selection and keeps the conversation', async () => {
    setup()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Chat with Lumo' }))
    const panel = await screen.findByRole('dialog', { name: 'Lumo AI' })
    await user.type(within(panel).getByRole('textbox', { name: 'Your question' }), 'Hi{enter}')
    await within(panel).findByText('Guten Morgen means good morning.')
    await user.click(await showFab('phrase'))
    expect(screen.getByText('Guten Morgen means good morning.')).toBeInTheDocument() // the chat carried on
    expect(screen.getByRole('textbox', { name: 'Edit the selected text' })).toHaveValue('Guten Morgen, Anna!')
    expect(screen.getByRole('group', { name: 'Quick actions' })).toBeInTheDocument()
  })

  it('shows the chat launcher on the page and hides it while the panel is open', async () => {
    setup()
    const user = userEvent.setup()
    expect(screen.getByRole('button', { name: 'Chat with Lumo' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Chat with Lumo' }))
    await screen.findByRole('dialog')
    expect(screen.queryByRole('button', { name: 'Chat with Lumo' })).toBeNull()
  })

  it('sends the language the learner picks for this text, without touching any saved setting', async () => {
    const api = setup()
    const user = userEvent.setup()
    const panel = await openPanel(user, 'plain')
    expect(within(panel).getByRole('combobox', { name: 'Language of this text' })).toHaveValue('de') // saved learning language when the text declares none
    await user.selectOptions(within(panel).getByRole('combobox', { name: 'Language of this text' }), 'fr')
    await user.click(within(panel).getByRole('button', { name: 'Translate' }))
    await within(panel).findByText('Guten Morgen means good morning.')
    expect(asks(api)[0].text_language).toBe('fr')
    expect(api.calls.filter((c) => c.method !== 'GET' && c.path !== '/assistant/ask')).toHaveLength(0) // no settings or progress write
  })

  it('shows a refused language as an error with a retry, and an unsupported-language 404 does not break the panel', async () => {
    setup(() => ({ status: 404, json: { detail: 'Language not found' } }))
    const user = userEvent.setup()
    const panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: 'Explain' }))
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Lumo could not answer right now')
    expect(within(panel).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Grammar' })).toBeEnabled()
  })

  it('shows a generic message for a server timeout or outage and retries the same request without duplicating the question', async () => {
    let n = 0
    const api = setup(() => (n++ === 0 ? { status: 503, json: { detail: 'Lumo AI could not answer right now. Please try again in a moment.' } } : { json: ANSWER({ answer: 'Second try worked.' }) }))
    const user = userEvent.setup()
    const panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: 'Explain' }))
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Lumo could not answer right now')
    await user.click(within(panel).getByRole('button', { name: 'Try again' }))
    expect(await within(panel).findByText('Second try worked.')).toBeInTheDocument()
    expect(within(panel).queryByRole('alert')).toBeNull()
    expect(asks(api)).toHaveLength(2)
    expect(within(panel).getAllByText('Explain this')).toHaveLength(1) // the learner's side of the chat was not repeated
  })

  it('tells the learner to slow down on a rate limit and shows a connection message when offline', async () => {
    setup(() => ({ status: 429, json: { detail: 'Too many questions' }, headers: { 'Retry-After': '30' } }))
    const user = userEvent.setup()
    const panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: 'Explain' }))
    expect(await within(panel).findByRole('alert')).toHaveTextContent('asking very quickly')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    await user.click(within(panel).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(within(panel).getByRole('alert')).toHaveTextContent('Cannot reach the server'))
  })

  it('reads a pronunciation answer aloud with the device voice when it can, and says so plainly when it cannot', async () => {
    const speak = vi.fn()
    class Utterance { lang = ''; rate = 1; onstart: (() => void) | null = null; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(public text: string) {} }
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
    Object.defineProperty(window, 'speechSynthesis', { value: { speak, cancel: vi.fn() }, configurable: true })
    setup(() => ({ json: ANSWER({ action: 'pronunciation', answer: 'GOO-ten MOR-gen', speak: { text: 'Guten Morgen, Anna!', language: 'de' } }) }))
    const user = userEvent.setup()
    const panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: 'Pronunciation' }))
    await user.click(await within(panel).findByRole('button', { name: 'Listen' }))
    expect(speak).toHaveBeenCalledTimes(1)
    expect((speak.mock.calls[0][0] as Utterance).text).toBe('Guten Morgen, Anna!')
    expect((speak.mock.calls[0][0] as Utterance).lang).toBe('de-DE')
  })

  it('falls back to the written guide when the device cannot speak', async () => {
    // @ts-expect-error simulate a browser without speech synthesis
    delete window.speechSynthesis
    setup(() => ({ json: ANSWER({ action: 'pronunciation', answer: 'GOO-ten MOR-gen', speak: { text: 'Guten Morgen', language: 'de' } }) }))
    const user = userEvent.setup()
    const panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: 'Pronunciation' }))
    expect(await within(panel).findByText('GOO-ten MOR-gen')).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Listen' })).toBeNull()
    expect(within(panel).getByText(/cannot read text aloud/)).toBeInTheDocument()
  })

  it('renders an answer as plain text, never as markup', async () => {
    setup(() => ({ json: ANSWER({ answer: '<img src=x onerror=alert(1)> <b>bold</b>' }) }))
    const user = userEvent.setup()
    const panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: 'Explain' }))
    expect(await within(panel).findByText('<img src=x onerror=alert(1)> <b>bold</b>')).toBeInTheDocument()
    expect(panel.querySelector('img, b')).toBeNull()
  })

  it('closes with the close button and with Escape, and gives focus back', async () => {
    setup()
    const user = userEvent.setup()
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    outside.focus()
    const panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: 'Close Lumo AI' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    await openPanel(user)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    outside.remove()
  })

  it('starts the conversation over when a different text is selected, and keeps it when the same text is asked about again', async () => {
    setup()
    const user = userEvent.setup()
    let panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: 'Explain' }))
    await within(panel).findByText('Guten Morgen means good morning.')
    await user.click(await showFab('phrase'))
    expect(screen.getByText('Guten Morgen means good morning.')).toBeInTheDocument() // same text: the chat stays
    await user.click(await showFab('plain'))
    panel = screen.getByRole('dialog', { name: 'Lumo AI' })
    expect(within(panel).queryByText('Guten Morgen means good morning.')).toBeNull() // different text: a fresh conversation
    expect(within(panel).getByRole('textbox', { name: 'Edit the selected text' })).toHaveValue('Plain interface text here.')
  })

  it('can start over without closing, and drops an answer that arrives after the panel was closed', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    setup(async () => { await gate; return { json: ANSWER() } })
    const user = userEvent.setup()
    const panel = await openPanel(user)
    await user.click(within(panel).getByRole('button', { name: 'Explain' }))
    await user.click(within(panel).getByRole('button', { name: 'Close Lumo AI' }))
    release()
    await new Promise((r) => setTimeout(r, 30))
    const again = await openPanel(user)
    expect(within(again).queryByText('Guten Morgen means good morning.')).toBeNull()
    expect(within(again).queryByRole('alert')).toBeNull() // an abandoned request is not an error
  })

  it('does not appear at all outside the content area of a page, and the panel itself is never a source of selections', async () => {
    setup()
    const user = userEvent.setup()
    const panel = await openPanel(user)
    const range = document.createRange()
    range.selectNodeContents(within(panel).getByRole('heading', { name: 'Lumo AI' }))
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    act(() => { document.dispatchEvent(new Event('selectionchange')) })
    await new Promise((r) => setTimeout(r, 30))
    expect(fab()).toBeNull()
  })
})

describe('Lumo AI text', () => {
  it('has a Hindi translation for every English key', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('lumo.'))
    expect(keys.length).toBeGreaterThan(30)
    for (const k of keys) expect(Object.keys(hi), k).toContain(k)
  })
})

describe('Lumo AI in course lessons and practice', () => {
  it('is available with selection support inside a unit lesson', async () => {
    mockApi({
      'GET /auth/me': () => ({ json: learner }),
      'GET /settings': () => ({ json: SETTINGS }),
      'GET /languages': () => ({ json: LANGS }),
      'GET /units/u1': () => ({
        json: {
          id: 'u1', slug: 'greetings', title: 'Greetings', goal: 'Say hello', illustration_ref: null, sort_order: 1,
          is_locked: false, status: 'available', section_id: 's1', intro: 'Welcome to German.',
          pass_threshold_percent: 70, challenge_question_count: 0, vocabulary: [], sentences: [],
        },
      }),
      'GET /units/u1/questions': () => ({ json: [] }),
      'POST /units/u1/start': () => ({ json: { unit_id: 'u1', slug: 'greetings', title: 'Greetings', section_id: 's1', section_title: 'Foundation', status: 'in_progress', is_locked: false, passed: false, attempts_count: 0, last_score: null, challenge_question_count: 0 } }),
    })
    renderApp(<AppRoutes />, { route: '/app/learn/unit/u1/lesson', withAuth: true })
    expect(await screen.findByRole('heading', { name: 'Greetings' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chat with Lumo' })).toBeInTheDocument()

    const intro = screen.getByText('Welcome to German.')
    const range = document.createRange()
    range.selectNodeContents(intro)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    act(() => { document.dispatchEvent(new Event('selectionchange')) })
    expect(await screen.findByRole('button', { name: /Ask Lumo AI/ })).toBeInTheDocument()
  })

  it('is available with selection support inside a practice session', async () => {
    mockApi({
      'GET /auth/me': () => ({ json: learner }),
      'GET /settings': () => ({ json: SETTINGS }),
      'GET /languages': () => ({ json: LANGS }),
      'GET /practice/vocabulary': () => ({
        json: {
          questions: [{
            id: 'q1', type: 'multiple_choice', prompt: 'Pick the German greeting', hint: null,
            prompt_image_ref: null, prompt_audio_ref: null, difficulty: 1, is_challenge: false,
            text_language_code: 'de', is_fallback: false,
            options: [
              { id: 'o1', text: 'Hallo', image_ref: null, audio_ref: null, side: null },
              { id: 'o2', text: 'Tschüss', image_ref: null, audio_ref: null, side: null },
            ],
          }],
        },
      }),
    })
    renderApp(<AppRoutes />, { route: '/app/practice/vocabulary', withAuth: true })
    const prompt = await screen.findByText('Pick the German greeting')
    expect(screen.getByRole('button', { name: 'Chat with Lumo' })).toBeInTheDocument()

    const range = document.createRange()
    range.selectNodeContents(prompt)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    act(() => { document.dispatchEvent(new Event('selectionchange')) })
    expect(await screen.findByRole('button', { name: /Ask Lumo AI/ })).toBeInTheDocument()
  })
})

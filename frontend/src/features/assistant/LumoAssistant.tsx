import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { BookOpen, Languages as LanguagesIcon, Lightbulb, ListPlus, MessageCircle, Mic, Send, Sparkles, Trash2, Volume2, X, type LucideIcon } from 'lucide-react'
import { ApiError } from '../../api/client'
import { assistant, languages as languagesApi, settings as settingsApi } from '../../api/endpoints'
import type { AssistantAction } from '../../api/types'
import { useI18n, type MessageKey } from '../../i18n/i18n'
import { registerBackOverlay } from '../../platform/nativeLifecycle'
import { Mascot } from '../../ui/Mascot'
import { useReducedMotion } from '../../ui/primitives'
import { speakAloud, ttsSupported } from '../speaking/speech'
import { captureSelection, MAX_SELECTION, pageKind, placeButton, type CapturedSelection } from './selection'

type QuickAction = Exclude<AssistantAction, 'ask'>
const QUICK: { id: QuickAction; label: MessageKey; ask: MessageKey; icon: LucideIcon }[] = [
  { id: 'explain', label: 'lumo.explain', ask: 'lumo.q.explain', icon: Lightbulb },
  { id: 'translate', label: 'lumo.translate', ask: 'lumo.q.translate', icon: LanguagesIcon },
  { id: 'grammar', label: 'lumo.grammar', ask: 'lumo.q.grammar', icon: BookOpen },
  { id: 'pronunciation', label: 'lumo.pronunciation', ask: 'lumo.q.pronunciation', icon: Volume2 },
  { id: 'examples', label: 'lumo.examples', ask: 'lumo.q.examples', icon: ListPlus },
]
const STARTERS: MessageKey[] = ['lumo.starter.phrase', 'lumo.starter.grammar', 'lumo.starter.quiz']
const MAX_QUESTION = 500
const BUTTON_SIZE = { width: 148, height: 40 }

interface Message {
  id: number
  role: 'user' | 'assistant'
  text: string
  speak?: { text: string; language: string } | null
}

interface Pending {
  action: AssistantAction
  question?: string
}

let nextId = 1

/**
 * Lumo AI: select text on a LingoTrack page and an "Ask Lumo AI" button appears beside it; it opens a small panel to explain, translate,
 * break down the grammar of, pronounce or exemplify the selection, or to ask a free question and follow up.
 *
 * Privacy: nothing is sent until the learner presses a quick action or Ask. The selection and the conversation live only in this
 * component's state (never stored, never written to the URL). Text inside inputs, text areas, editable regions and anything marked
 * data-lumo-ignore is never offered, and only content inside a [data-lumo-scope] region is eligible.
 */
export function LumoAssistant() {
  const { t } = useI18n()
  const reduce = useReducedMotion()
  const location = useLocation()

  const [offer, setOffer] = useState<CapturedSelection | null>(null) // the selection the floating button is attached to
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [lang, setLang] = useState('')
  const [nearby, setNearby] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const [error, setError] = useState('')
  const [question, setQuestion] = useState('')
  const [editing, setEditing] = useState(false) // keeps the selected-text box on screen while the learner is typing in it
  const [vvBox, setVvBox] = useState<{ maxHeight: number; bottom: number } | null>(null)

  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const abort = useRef<AbortController | null>(null)
  const lastRequest = useRef<Pending | null>(null)
  const raf = useRef(0)
  const messagesRef = useRef<Message[]>([])
  messagesRef.current = messages

  const settingsQuery = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get, staleTime: 60_000 })
  const catalogue = useQuery({ queryKey: ['languages'], queryFn: languagesApi.list, staleTime: 5 * 60_000 })
  const learningCode = settingsQuery.data?.learning_language.code ?? ''

  // ---- the floating button follows the live selection, staying clear of fixed header/nav bars
  const refresh = useCallback(() => {
    const c = captureSelection()
    setOffer(c)
    if (!c) {
      setPos(null)
      return
    }
    const vv = window.visualViewport
    const vw = vv?.width ?? window.innerWidth
    const vh = vv?.height ?? window.innerHeight
    const capTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cap-inset-top')) || 0
    const topbar = document.querySelector<HTMLElement>('.topbar')
    const topbarVisible = topbar && getComputedStyle(topbar).display !== 'none'
    const topInset = Math.max(capTop, topbarVisible ? topbar.getBoundingClientRect().bottom : 0) + 8
    const tabbar = document.querySelector<HTMLElement>('.tabbar')
    const tabVisible = tabbar && getComputedStyle(tabbar).display !== 'none'
    const tabInset = tabVisible ? Math.max(0, vh - tabbar.getBoundingClientRect().top) : 0
    const runner = document.querySelector<HTMLElement>('.runner-bar')
    const runnerInset = runner ? Math.max(0, vh - runner.getBoundingClientRect().top) : 0
    const bottomInset = Math.max(8, tabInset + 8, runnerInset + 8)
    setPos(placeButton(c.rect, { width: vw, height: vh }, BUTTON_SIZE, { top: topInset, bottom: bottomInset }))
  }, [])
  const schedule = useCallback(() => {
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(refresh)
  }, [refresh])

  useEffect(() => {
    document.addEventListener('selectionchange', schedule)
    document.addEventListener('mouseup', schedule)
    document.addEventListener('keyup', schedule)
    window.addEventListener('scroll', schedule, true) // capture: scrolling containers count too
    window.addEventListener('resize', schedule)
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (buttonRef.current?.contains(target) || panelRef.current?.contains(target)) return
      setOffer(null)
      setPos(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      cancelAnimationFrame(raf.current)
      document.removeEventListener('selectionchange', schedule)
      document.removeEventListener('mouseup', schedule)
      document.removeEventListener('keyup', schedule)
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [schedule])

  // a new page means a new context: hide the button (the open panel keeps its own text)
  useEffect(() => {
    setOffer(null)
    setPos(null)
  }, [location.pathname])

  // ---- opening and closing
  const close = useCallback(() => {
    abort.current?.abort()
    setOpen(false)
    setStatus('idle')
    setError('')
    returnFocus.current?.focus?.()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (open) close()
      else if (offer) {
        setOffer(null)
        setPos(null)
      }
    }
    document.addEventListener('keydown', onKey)
    let unregisterOverlay: (() => void) | null = null
    if (open) unregisterOverlay = registerBackOverlay(close)
    else if (offer) {
      unregisterOverlay = registerBackOverlay(() => {
        setOffer(null)
        setPos(null)
      })
    }
    return () => {
      document.removeEventListener('keydown', onKey)
      unregisterOverlay?.()
    }
  }, [open, offer, close])

  useEffect(() => () => abort.current?.abort(), [])

  useLayoutEffect(() => {
    if (open) panelRef.current?.focus()
  }, [open])

  useEffect(() => {
    const vv = window.visualViewport
    if (!open || !vv) { setVvBox(null); return }
    const sync = () => {
      const keyboardOpen = vv.height < window.innerHeight - 24
      if (!keyboardOpen) {
        setVvBox(null)
        return
      }
      const bottom = Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height)))
      const capTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--cap-inset-top')) || 0
      setVvBox({ maxHeight: Math.max(200, Math.round(vv.height - capTop) - 10), bottom })
    }
    sync()
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    return () => {
      vv.removeEventListener('resize', sync)
      vv.removeEventListener('scroll', sync)
    }
  }, [open])

  const hasText = text.trim().length > 0
  const showSelected = hasText || editing

  // a new answer, the thinking dots or an error: scroll the panel to it (the selected text and the actions stay in place above)
  useEffect(() => {
    const body = bodyRef.current
    if (body && typeof body.scrollTo === 'function') body.scrollTo({ top: body.scrollHeight, behavior: reduce ? 'auto' : 'smooth' })
  }, [messages.length, status, reduce])

  const openWith = (c: CapturedSelection) => {
    returnFocus.current = (document.activeElement as HTMLElement | null) ?? null
    if (text.trim() && c.text !== text) { // a different selection starts a fresh conversation; a plain chat carries on
      abort.current?.abort()
      setMessages([])
      setStatus('idle')
      setError('')
    }
    setText(c.text)
    setNearby(c.nearby)
    setLang(c.lang ?? '')
    setOffer(null)
    setPos(null)
    setOpen(true)
  }

  // the chat can also be opened with no selection at all
  const openChat = () => {
    returnFocus.current = launcherRef.current
    setOffer(null)
    setPos(null)
    setOpen(true)
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  // ---- asking
  const run = async (req: Pending, addUser: boolean) => {
    const selected = text.trim().slice(0, MAX_SELECTION)
    if (status === 'loading') return
    if (req.action === 'ask' ? !req.question?.trim() : !selected) return // a quick action needs a selection, a question does not
    lastRequest.current = req
    const before = messagesRef.current
    const userText = req.action === 'ask' ? (req.question ?? '') : t(QUICK.find((q) => q.id === req.action)!.ask)
    if (addUser) setMessages((m) => [...m, { id: nextId++, role: 'user', text: userText }])
    setStatus('loading')
    setError('')
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    const history = before.slice(-6).map((m) => ({ role: m.role, text: m.text.slice(0, 800) }))
    const surrounding = selected && nearby && nearby !== selected ? nearby.slice(0, 600) : undefined
    try {
      const res = await assistant.ask(
        {
          ...(selected ? { selected_text: selected } : {}),
          action: req.action,
          ...(req.action === 'ask' ? { question: req.question!.trim().slice(0, MAX_QUESTION) } : {}),
          ...(selected && effectiveLang ? { text_language: effectiveLang } : {}),
          context: { page: pageKind(location.pathname), title: document.querySelector('h1')?.textContent?.trim().slice(0, 120) || undefined, surrounding },
          history,
        },
        controller.signal,
      )
      if (controller.signal.aborted) return // the panel was closed or restarted while this was in flight
      setMessages((m) => [...m, { id: nextId++, role: 'assistant', text: res.answer, speak: res.speak }])
      setStatus('idle')
    } catch (e) {
      if ((e as Error).name === 'AbortError' || controller.signal.aborted) return
      setStatus('error')
      setError(e instanceof ApiError ? (e.status === 429 ? t('lumo.error.limit') : e.network ? t('lumo.error.network') : t('lumo.error.generic')) : t('lumo.error.generic'))
    }
  }

  const submitQuestion = () => {
    const q = question.trim()
    if (!q) return
    setQuestion('')
    void run({ action: 'ask', question: q }, true)
  }

  const startOver = () => {
    abort.current?.abort()
    setMessages([])
    setStatus('idle')
    setError('')
  }

  const effectiveLang = lang || learningCode // the language the page declared for this text, else the saved learning language
  const canAsk = hasText && status !== 'loading'
  const canSend = question.trim().length > 0 && status !== 'loading'
  const languageOptions = catalogue.data ?? []
  const known = languageOptions.some((l) => l.code === effectiveLang)

  return createPortal(
    <>
      {offer && pos && (
        <button
          ref={buttonRef}
          type="button"
          className="lumo-fab"
          style={{ top: pos.top, left: pos.left }}
          onPointerDown={(e) => e.preventDefault()} // keep the page selection while focus moves
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => openWith(offer)}
        >
          <Sparkles size={16} aria-hidden /> {t('lumo.ask')}
        </button>
      )}

      {!open && !offer && (
        <button ref={launcherRef} type="button" className="lumo-launch" aria-label={t('lumo.chat')} data-lumo-ignore onClick={openChat}>
          <MessageCircle size={22} aria-hidden />
          <span className="lumo-launch-text">{t('lumo.chat')}</span>
        </button>
      )}

      {open && (
        <motion.div
          ref={panelRef}
          role="dialog"
          aria-label={t('lumo.title')}
          tabIndex={-1}
          data-lumo-ignore
          className="lumo-panel"
          style={vvBox ? { maxHeight: `${vvBox.maxHeight}px`, bottom: `${vvBox.bottom}px` } : undefined}
          initial={reduce ? false : { opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
          <header className="lumo-head">
            <Mascot mood={status === 'loading' ? 'think' : 'idle'} size={34} />
            <div className="lumo-titles">
              <h2>{t('lumo.title')}</h2>
              <p>{t('lumo.tagline')}</p>
            </div>
            {messages.length > 0 && <button type="button" className="lumo-link lumo-reset" onClick={startOver}>{t('lumo.clear')}</button>}
            <button type="button" className="lumo-x" aria-label={t('lumo.close')} onClick={close}><X size={18} aria-hidden /></button>
          </header>

          <div className="lumo-body" ref={bodyRef}>
            {showSelected && (
            <section className="lumo-selected" aria-label={t('lumo.selected')}>
              <label htmlFor="lumo-text">{t('lumo.selected')}</label>
              <textarea
                id="lumo-text"
                value={text}
                maxLength={MAX_SELECTION}
                rows={2}
                placeholder={t('lumo.selected.empty')}
                aria-label={t('lumo.selected.edit')}
                onChange={(e) => setText(e.target.value)}
                onFocus={() => setEditing(true)}
                onBlur={() => setEditing(false)}
              />
              <div className="lumo-selected-row">
                <span className="lumo-lang">
                  <LanguagesIcon size={14} aria-hidden />
                  <label className="sr-only" htmlFor="lumo-lang">{t('lumo.language')}</label>
                  <select id="lumo-lang" value={effectiveLang} onChange={(e) => setLang(e.target.value)}>
                    {!known && effectiveLang && <option value={effectiveLang}>{effectiveLang}</option>}
                    {languageOptions.map((l) => <option key={l.code} value={l.code}>{l.native_name === l.name ? l.name : `${l.native_name} - ${l.name}`}</option>)}
                  </select>
                </span>
                <button type="button" className="lumo-link" disabled={!text} onClick={() => setText('')}><Trash2 size={13} aria-hidden /> {t('lumo.selected.remove')}</button>
              </div>
            </section>
            )}

            {hasText && (
            <div className="lumo-actions" role="group" aria-label={t('lumo.actions')}>
              {QUICK.map((q) => (
                <button key={q.id} type="button" className={`lumo-chip lumo-chip-${q.id}`} disabled={!canAsk} onClick={() => void run({ action: q.id }, true)}>
                  <q.icon size={15} aria-hidden /> {t(q.label)}
                </button>
              ))}
            </div>
            )}

            <div className="lumo-chat" role="log" aria-label={t('lumo.conversation')} aria-live="polite">
              {messages.length === 0 && status !== 'loading' && status !== 'error' && <p className="lumo-empty">{hasText ? t('lumo.empty') : t('lumo.empty.chat')}</p>}
              {messages.length === 0 && !hasText && status === 'idle' && (
                <div className="lumo-starters" role="group" aria-label={t('lumo.starters')}>
                  {STARTERS.map((k) => (
                    <button key={k} type="button" className="lumo-chip" onClick={() => void run({ action: 'ask', question: t(k) }, true)}>{t(k)}</button>
                  ))}
                </div>
              )}
              {messages.map((m) => (
                <div key={m.id} className={`lumo-msg is-${m.role}`}>
                  <strong>{m.role === 'user' ? t('lumo.you') : t('lumo.lumo')}</strong>
                  <p>{m.text}</p>
                  {m.speak && (
                    ttsSupported() ? (
                      <button type="button" className="lumo-chip lumo-listen" onClick={() => speakAloud(m.speak!.text, m.speak!.language)}>
                        <Volume2 size={14} aria-hidden /> {t('lumo.listen')}
                      </button>
                    ) : (
                      <small className="muted"><Mic size={12} aria-hidden /> {t('lumo.listen.none')}</small>
                    )
                  )}
                </div>
              ))}
              {status === 'loading' && <p className="lumo-thinking" role="status"><span className="lumo-dots" aria-hidden><i /><i /><i /></span> {t('lumo.thinking')}</p>}
              {status === 'error' && (
                <div className="lumo-error" role="alert">
                  <p>{error}</p>
                  <button type="button" className="lumo-chip" onClick={() => lastRequest.current && void run(lastRequest.current, false)}>{t('lumo.retry')}</button>
                </div>
              )}
            </div>
          </div>

          <footer className="lumo-foot">
            <form className="lumo-ask" onSubmit={(e) => { e.preventDefault(); submitQuestion() }}>
              <label className="sr-only" htmlFor="lumo-q">{t('lumo.question')}</label>
              <input
                id="lumo-q"
                ref={inputRef}
                type="text"
                enterKeyHint="send"
                value={question}
                maxLength={MAX_QUESTION}
                placeholder={hasText ? t('lumo.question.placeholder') : t('lumo.question.chat')}
                onChange={(e) => setQuestion(e.target.value)}
              />
              <button type="submit" className="lumo-send" disabled={!canSend} aria-label={t('lumo.send')}>
                <Send size={16} aria-hidden />
              </button>
            </form>
            <p className="lumo-note">{t('lumo.note')}</p>
          </footer>
        </motion.div>
      )}
    </>,
    document.body,
  )
}

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { translations } from '../api/endpoints'
import { en, type MessageKey, type Messages } from './locales/en'
import { hi } from './locales/hi'

/**
 * Interface localisation.
 *  - "en" and "hi" have COMPLETE frontend catalogs (src/i18n/locales): no network call, no machine translation.
 *  - Other interface languages (kn, ta, te) show English, except the ~21 strings the backend's closed catalog can
 *    translate (GET /translations, cached in localStorage for a day). We never pretend the rest is translated.
 * Learning-language content (German words, phrases, sentences) is never passed through here.
 */
export type { MessageKey }

const BUNDLES: Record<string, Messages> = { en, hi }
export const FRONTEND_LOCALES = Object.keys(BUNDLES)

type Vars = Record<string, string | number>

export function format(template: string, vars?: Vars, plural = false): string {
  let out = template
  if (vars) {
    const n = typeof vars.n === 'number' ? vars.n : undefined
    // English plural helper: "word(s)" becomes "word" or "words" from {n}. Other locales do not use it.
    if (plural && n !== undefined) out = out.replace(/(\p{L}+)\(s\)/gu, (_, w: string) => (n === 1 ? w : `${w}s`))
    out = out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
  }
  return out
}

interface Cached {
  version: string
  translations: Record<string, string>
  fetchedAt: number
}

const DAY = 24 * 60 * 60 * 1000
const cacheKey = (lang: string) => `lingotrack.i18n.${lang}`

function readCache(lang: string): Cached | null {
  try {
    const raw = localStorage.getItem(cacheKey(lang))
    return raw ? (JSON.parse(raw) as Cached) : null
  } catch {
    return null
  }
}

function writeCache(lang: string, value: Cached) {
  try {
    localStorage.setItem(cacheKey(lang), JSON.stringify(value))
  } catch {
    /* storage full or blocked: the in-memory copy still works */
  }
}

interface I18nApi {
  language: string
  /** True when every string comes from the frontend catalog of this language. */
  complete: boolean
  t: (key: MessageKey, vars?: Vars) => string
  /** Locale for Intl (dates, numbers). */
  locale: string
  status: 'idle' | 'loading' | 'ready' | 'fallback'
}

const defaultApi: I18nApi = {
  language: 'en',
  complete: true,
  locale: 'en',
  status: 'idle',
  t: (key, vars) => format(en[key], vars, true),
}
const I18nContext = createContext<I18nApi>(defaultApi)

export function I18nProvider({ language, children }: { language: string | null; children: ReactNode }) {
  const lang = language ?? 'en'
  const bundle = BUNDLES[lang]
  const [overlay, setOverlay] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<I18nApi['status']>('idle')

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  useEffect(() => {
    if (bundle) {
      setOverlay({})
      setStatus('idle')
      return
    }
    const cached = readCache(lang)
    if (cached) {
      setOverlay(cached.translations)
      setStatus('ready')
      if (Date.now() - cached.fetchedAt < DAY) return
    } else {
      setOverlay({})
      setStatus('loading')
    }
    let cancelled = false
    translations
      .get(lang)
      .then((res) => {
        if (cancelled) return
        if (res.status === 'fallback') {
          setStatus(cached ? 'ready' : 'fallback')
          return
        }
        setOverlay(res.translations)
        setStatus('ready')
        writeCache(lang, { version: res.version, translations: res.translations, fetchedAt: Date.now() })
      })
      .catch(() => {
        if (!cancelled) setStatus(cached ? 'ready' : 'fallback')
      })
    return () => {
      cancelled = true
    }
  }, [lang, bundle])

  const value = useMemo<I18nApi>(() => {
    const english = lang === 'en' || !bundle
    return {
      language: lang,
      complete: !!bundle,
      locale: lang,
      status,
      t: (key, vars) => {
        const text = bundle ? bundle[key] : (overlay[key] ?? en[key])
        return format(text ?? en[key], vars, english)
      },
    }
  }, [lang, bundle, overlay, status])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export const useI18n = () => useContext(I18nContext)

/** Kept for older call sites and tests: the English text of a key. */
export const EN = en

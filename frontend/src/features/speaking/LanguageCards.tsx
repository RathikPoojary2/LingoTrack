import { useState } from 'react'
import { Check } from 'lucide-react'
import { useI18n } from '../../i18n/i18n'
import { LanguageFlag } from '../../ui/flags'
import type { Level, SpeakingLanguage } from '../../api/types'
import { landmarkSrc } from './landmarks'

export interface Choice {
  language: string
  scenario: string
  level: Level
}

/** Name shown as "ಕನ್ನಡ — Kannada"; when the native name is the same as the English one it is shown once. */
export function LanguageLabel({ lang }: { lang: Pick<SpeakingLanguage, 'code' | 'name' | 'native_name'> }) {
  const same = lang.native_name.trim().toLowerCase() === lang.name.trim().toLowerCase()
  return (
    <>
      <span className="sp-lang-native" lang={lang.code}>{lang.native_name}</span>
      {!same && <span className="sp-lang-english"> &mdash; {lang.name}</span>}
    </>
  )
}

/** A short greeting shown in the tutor's speech bubble before a session (device text-to-speech reads it; no network or model call). */
export const GREETING: Record<string, string> = {
  en: 'Hello!', hi: 'नमस्ते!', kn: 'ನಮಸ್ಕಾರ!', ta: 'வணக்கம்!', te: 'నమస్కారం!', de: 'Hallo!', es: '¡Hola!', fr: 'Bonjour !', it: 'Ciao!', ja: 'こんにちは！',
}

/** Scenic sky-and-hills SVG shown only if a language code has no local landmark asset. */
function ScenicFallback() {
  return (
    <svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" focusable="false">
      <defs>
        <linearGradient id="sp-fb-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#5bb8f0" />
          <stop offset="100%" stopColor="#d8f2ff" />
        </linearGradient>
      </defs>
      <rect width="400" height="300" fill="url(#sp-fb-sky)" />
      <circle cx="315" cy="70" r="24" fill="#fff6bd" />
      <ellipse cx="95" cy="64" rx="34" ry="11" fill="#fff" opacity="0.85" />
      <path d="M0 205 Q100 165 200 195 T400 185 V300 H0 Z" fill="#68bf96" />
      <path d="M0 242 Q125 218 250 242 T400 232 V300 H0 Z" fill="#358f6e" />
    </svg>
  )
}

/** The landmark illustration for a language (decorative: the language name next to it is the label). */
function Photo({ code, className }: { code: string; className: string }) {
  const [failed, setFailed] = useState(false)
  const src = landmarkSrc(code)
  return (
    <span className={className} aria-hidden>
      {src && !failed ? (
        <img src={src} alt="" loading="eager" decoding="async" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <ScenicFallback />
      )}
    </span>
  )
}

/**
 * Step 1: one photo card per catalogue language. Pressing a card chooses that language for this conversation and moves on to the next
 * step. The catalogue comes from the server (nothing is typed in here). A language that cannot be used for voice is disabled and says
 * why. The card for the language chosen so far carries a check mark (and aria-current), so coming back shows where you were.
 */
export function LanguageCards({
  languages, current, onChoose, labelledBy,
}: {
  languages: SpeakingLanguage[]
  current: string
  onChoose: (code: string) => void
  labelledBy: string
}) {
  const { t } = useI18n()
  return (
    <ul className="sp-lang-grid" aria-labelledby={labelledBy}>
      {languages.map((l) => {
        const on = l.code === current
        const same = l.native_name.trim().toLowerCase() === l.name.trim().toLowerCase()
        return (
          <li key={l.code}>
            <button
              type="button"
              disabled={!l.supported}
              aria-current={on ? 'true' : undefined}
              className={`sp-lang-card ${on ? 'is-selected' : ''}`}
              onClick={() => onChoose(l.code)}
              title={l.capabilities.note}
            >
              {on && <span className="sp-lang-check" aria-hidden><Check size={14} strokeWidth={3.5} /></span>}
              <span className="sp-lang-photo">
                <Photo code={l.code} className="sp-lang-img" />
                {l.flag && <span className="sp-lang-flag" aria-hidden><LanguageFlag code={l.code} height={15} /></span>}
              </span>
              <span className="sp-lang-text">
                <span className="sp-lang-native" lang={l.code}>{l.native_name}</span>
                <span className="sp-lang-english">{same ? l.name : <><span className="sr-only"> &mdash; </span>{l.name}</>}</span>
                {!l.supported && (
                  <span className="sp-lang-meta">
                    {!l.supported && <span className="sp-tag sp-tag-warn">{t('speak.lang.unsupported')}</span>}
                  </span>
                )}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Step 2: the chosen language as one larger card (photo, native + English name, writing system) with a way back to step 1. */
export function LanguageSummary({ lang, onChange }: { lang: SpeakingLanguage; onChange: () => void }) {
  const { t } = useI18n()
  return (
    <section className="sp-chosen" aria-labelledby="sp-chosen-h">
      <Photo code={lang.code} className="sp-chosen-img" />
      <div className="sp-chosen-text">
        <h2 id="sp-chosen-h" className="sp-chosen-label">{t('speak.setup.language')}</h2>
        <p className="sp-chosen-name"><LanguageLabel lang={lang} /></p>
        <p className="sp-chosen-meta">
          {lang.script && <span className="sp-tag">{t('speak.lang.script', { script: lang.script.split(' (')[0] })}</span>}
        </p>
        <button type="button" className="btn btn-soft btn-sm" onClick={onChange}>{t('speak.switch')}</button>
      </div>
    </section>
  )
}

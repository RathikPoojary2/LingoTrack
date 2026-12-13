import { LanguageFlag } from '../../ui/flags'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { motion, AnimatePresence } from 'motion/react'
import { languages } from '../../api/endpoints'
import type { LanguageOut } from '../../api/types'
import { useI18n } from '../../i18n/i18n'

/** A friendly greeting per language for the preview card. Marketing copy only, not learner data. */
const GREETING: Record<string, { hello: string; say: string }> = {
  en: { hello: 'Hello', say: 'Hello, nice to meet you!' },
  de: { hello: 'Hallo', say: 'Hallo, schön dich zu sehen!' },
  es: { hello: 'Hola', say: 'Hola, ¡encantado de conocerte!' },
  fr: { hello: 'Bonjour', say: 'Bonjour, ravi de vous voir !' },
  it: { hello: 'Ciao', say: 'Ciao, piacere di conoscerti!' },
  ja: { hello: 'こんにちは', say: 'こんにちは、はじめまして！' },
  hi: { hello: 'नमस्ते', say: 'नमस्ते, आपसे मिलकर खुशी हुई!' },
  kn: { hello: 'ನಮಸ್ಕಾರ', say: 'ನಮಸ್ಕಾರ, ನಿಮ್ಮನ್ನು ಭೇಟಿಯಾಗಿ ಸಂತೋಷ!' },
  ta: { hello: 'வணக்கம்', say: 'வணக்கம், உங்களைச் சந்தித்ததில் மகிழ்ச்சி!' },
  te: { hello: 'నమస్కారం', say: 'నమస్కారం, మిమ్మల్ని కలిసినందుకు సంతోషం!' },
}

const FOREIGN_PREVIEW_CODES = new Set(['de', 'es', 'fr', 'it', 'ja'])

export function LanguagePreview() {
  const { t } = useI18n()
  const q = useQuery({ queryKey: ['languages'], queryFn: languages.list, staleTime: 5 * 60_000, retry: 1 })
  const list: LanguageOut[] = q.data ?? []
  const [picked, setPicked] = useState<string | null>(null)
  const learnable = list.filter((l) => l.is_learning_language && FOREIGN_PREVIEW_CODES.has(l.code))
  const current = learnable.find((l) => l.code === picked) ?? learnable[0]
  const g = current ? GREETING[current.code] : undefined

  return (
    <div className="lang-preview panel">
      <h3 id="lp-h">{t('landing.languages.pick')}</h3>
      {q.isPending && <div className="skeleton" style={{ height: 120 }} role="status" aria-label={t('common.loading')} />}
      {q.isError && (
        <div className="notice notice-warn" role="status">
          <span>{t('landing.languages.error')}</span>
          <button type="button" className="btn btn-sm btn-soft" onClick={() => void q.refetch()}>{t('common.retry')}</button>
        </div>
      )}
      {learnable.length > 0 && (
        <>
          <div className="lang-chips" role="radiogroup" aria-labelledby="lp-h">
            {learnable.map((l) => (
              <button key={l.code} type="button" role="radio" aria-checked={current?.code === l.code} className={`lang-chip ${current?.code === l.code ? 'is-selected' : ''}`} onClick={() => setPicked(l.code)}>
                <LanguageFlag code={l.code} height={18} /> {l.name}
              </button>
            ))}
          </div>
          <AnimatePresence mode="wait">
            {current && (
              <motion.div key={current.code} className="lang-bubble" initial={{ opacity: 0, y: 10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
                <p className="lang-hello" lang={current.code}>{g?.hello ?? current.native_name}</p>
                <p className="muted" lang={current.code}>{g?.say ?? current.native_name}</p>
                <p className="small"><strong>{current.name}</strong> ({current.native_name}) {t('landing.languages.note')}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
      {q.isSuccess && learnable.length === 0 && <p className="muted">{t('landing.languages.empty')}</p>}
    </div>
  )
}

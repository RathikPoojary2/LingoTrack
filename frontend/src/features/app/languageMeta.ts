import { COUNTRY_NAME, LANGUAGE_GEO } from '../../ui/flags'

/**
 * Display decoration for the languages the API returns. The LIST of languages always comes from GET /languages; nothing here adds, removes or
 * enables a language. A code that is not listed here still renders (with a neutral scene and no script name).
 */
export const SCRIPT_NAME: Record<string, string> = {
  en: 'Latin', de: 'Latin', es: 'Latin', fr: 'Latin', it: 'Latin', pt: 'Latin',
  ja: 'Japanese (Hiragana, Katakana and Kanji)', ko: 'Hangul', zh: 'Chinese characters (Hanzi)', ru: 'Cyrillic',
  ar: 'Arabic', ur: 'Arabic (Nastaliq)', hi: 'Devanagari', mr: 'Devanagari', sa: 'Devanagari', kok: 'Devanagari',
  kn: 'Kannada', ta: 'Tamil', te: 'Telugu', ml: 'Malayalam', bn: 'Bengali', as: 'Bengali-Assamese', gu: 'Gujarati', pa: 'Gurmukhi', or: 'Odia',
}

/** "India, Pakistan" for a language, from the same country metadata the flags use. Empty when the language is not mapped. */
export function regionOf(code: string): string {
  const geo = LANGUAGE_GEO[code]
  return geo ? [geo.primary, ...geo.also].map((c) => COUNTRY_NAME[c] ?? c).join(', ') : ''
}

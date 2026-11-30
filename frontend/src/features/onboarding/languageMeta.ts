import type { LanguageOut } from '../../api/types'

/** The Indian languages in the catalogue (used by the "Indian" / "International" filter). */
export const INDIAN_LANGUAGES: ReadonlySet<string> = new Set(['kn', 'hi', 'ta', 'te', 'ml', 'bn', 'mr', 'gu', 'pa', 'or', 'ur', 'as', 'sa', 'kok'])

export type LanguageFilter = 'all' | 'indian' | 'international' | 'ready'

/** A language can be chosen to learn only when its lessons exist (the server enforces the same rule). */
export const canLearn = (l: LanguageOut): boolean => l.is_learning_language && l.learning_status !== 'coming_soon'

/** Learning options shown in the picker: every language that has lessons plus the planned ones, which are listed but disabled. */
export const isLearningCandidate = (l: LanguageOut): boolean => l.is_learning_language || l.learning_status === 'coming_soon'

export function matchesFilter(l: LanguageOut, filter: LanguageFilter): boolean {
  if (filter === 'indian') return INDIAN_LANGUAGES.has(l.code)
  if (filter === 'international') return !INDIAN_LANGUAGES.has(l.code)
  if (filter === 'ready') return canLearn(l)
  return true
}

/** Case-insensitive match on the English name, the native name or the code. */
export function matchesQuery(l: LanguageOut, query: string): boolean {
  const q = query.trim().toLowerCase()
  return !q || l.name.toLowerCase().includes(q) || l.native_name.toLowerCase().includes(q) || l.code.toLowerCase() === q
}

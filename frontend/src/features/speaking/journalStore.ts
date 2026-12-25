import type { SpeakingCharacter, SpeakingFeedback, SpeakingJournalEntry, SpeakingQuest, SpeakingTurn } from '../../api/types'

/**
 * In-tab fallback memory for legacy mock tests, plus idempotent per-conversation submission
 * deduplication so navigating away right after finishing never drops or duplicates a journal entry.
 */
export interface JournalEntry {
  finishedAt: number
  languageCode: string
  languageName: string
  level: string
  seconds: number
  mode: 'free' | 'quest'
  character: SpeakingCharacter | null
  quest: SpeakingQuest | null
  turns: SpeakingTurn[]
  feedback: SpeakingFeedback | null
}

let latest: JournalEntry | null = null
const inflightSubmissions = new Map<string, Promise<SpeakingJournalEntry>>()

export function createClientSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `spk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function submitJournalOnce(
  clientSessionId: string,
  submit: () => Promise<SpeakingJournalEntry>,
): Promise<SpeakingJournalEntry> {
  const existing = inflightSubmissions.get(clientSessionId)
  if (existing) return existing
  const promise = submit().catch((err) => {
    inflightSubmissions.delete(clientSessionId)
    throw err
  })
  inflightSubmissions.set(clientSessionId, promise)
  return promise
}

export function clearJournalSubmissions(): void {
  inflightSubmissions.clear()
}

export const journal = {
  get: (): JournalEntry | null => latest,
  set: (entry: JournalEntry) => { latest = entry },
  clear: () => {
    latest = null
    inflightSubmissions.clear()
  },
}

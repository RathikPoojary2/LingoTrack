import type { SpeakingCharacter, SpeakingFeedback, SpeakingQuest, SpeakingTurn } from '../../api/types'

/**
 * The Speaking Journal's only memory: the most recent finished conversation and its review, kept in this browser tab's memory and nowhere
 * else (not in storage, not on the server), so it is gone when the page is closed. A saved history of past sessions needs server storage that
 * has not been approved, so the Journal says so instead of pretending.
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

export const journal = {
  get: (): JournalEntry | null => latest,
  set: (entry: JournalEntry) => { latest = entry },
  clear: () => { latest = null },
}

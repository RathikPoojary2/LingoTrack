import type { ReviewAgentEvent, SpeakingFeedback } from '../api/types'

/** One Server-Sent Event frame, as the server writes it. */
export const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

const ANALYST_FIELDS = ['useful_phrases', 'corrections', 'improved_sentences', 'next_practice', 'vocabulary_used', 'new_vocabulary', 'fluency', 'comprehension', 'focus_areas']
const pick = (obj: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]]))

/** What the agents would report for a finished review, in the order they finish (analyst, quest, practice, coach), then the merged review. */
export function reviewEvents(fb: SpeakingFeedback, opts: { quest?: boolean; statuses?: Partial<Record<string, ReviewAgentEvent['status']>> } = {}): { name: string; data: unknown }[] {
  const s = (fb.summary ?? {}) as Record<string, unknown>
  const status = (agent: string, fallback: ReviewAgentEvent['status'] = 'done') => opts.statuses?.[agent] ?? fallback
  const hasQuest = opts.quest ?? Array.isArray(s.objectives)
  const planned = hasQuest ? ['analyst', 'quest', 'practice', 'coach'] : ['analyst', 'practice', 'coach']
  const out: { name: string; data: unknown }[] = [{ name: 'start', data: { agents: planned } }]
  if (fb.summary) out.push({ name: 'agent', data: { agent: 'analyst', status: status('analyst'), note: '', data: status('analyst') === 'done' ? pick(s, ANALYST_FIELDS) : null } })
  else out.push({ name: 'agent', data: { agent: 'analyst', status: 'failed', note: 'unavailable', data: null } })
  if (hasQuest) out.push({ name: 'agent', data: { agent: 'quest', status: status('quest'), note: '', data: status('quest') === 'done' && fb.summary ? pick(s, ['objectives', 'quest_completed']) : null } })
  out.push({ name: 'agent', data: { agent: 'practice', status: status('practice', s.practice ? 'done' : 'skipped'), note: '', data: s.practice ? { practice: s.practice } : null } })
  out.push({ name: 'agent', data: { agent: 'coach', status: 'done', note: '', data: { next_activity: fb.next_activity ?? null } } })
  out.push({ name: 'complete', data: fb })
  return out
}

/** The handler output a mocked fetch needs to answer POST /speaking/review. */
export function reviewStream(fb: SpeakingFeedback, opts?: Parameters<typeof reviewEvents>[1]) {
  return { text: reviewEvents(fb, opts).map((e) => frame(e.name, e.data)).join(''), headers: { 'Content-Type': 'text/event-stream' } }
}

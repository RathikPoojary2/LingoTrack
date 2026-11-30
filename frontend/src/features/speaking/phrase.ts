/** Comparing what the speech recogniser heard with the phrase the learner was asked to say. Feedback only: it never scores. */

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // fold umlauts and accents (recognisers differ in how they spell them)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function levenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (!m) return n
  if (!n) return m
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[n]
}

export const similarity = (a: string, b: string) => (a || b ? 1 - levenshtein(a, b) / Math.max(a.length, b.length) : 1)

export type Verdict = 'match' | 'close' | 'different' | 'silence'

export interface Evaluation {
  verdict: Verdict
  /** 0-100, how close the whole phrase is. */
  percent: number
  /** Words of the expected phrase that were not heard (or heard differently), in the original spelling. */
  missing: string[]
}

export const MATCH_AT = 0.85
export const CLOSE_AT = 0.6

export function evaluatePhrase(expected: string, heard: string): Evaluation {
  const heardNorm = normalize(heard)
  if (!heardNorm) return { verdict: 'silence', percent: 0, missing: [] }
  const expectedNorm = normalize(expected)
  const score = similarity(expectedNorm, heardNorm)
  const heardWords = heardNorm.split(' ')
  const missing = expected
    .split(/\s+/)
    .filter((w) => normalize(w))
    .filter((w) => !heardWords.some((h) => similarity(normalize(w), h) >= 0.75))
  const verdict: Verdict = score >= MATCH_AT && missing.length === 0 ? 'match' : score >= CLOSE_AT ? 'close' : 'different'
  return { verdict, percent: Math.round(score * 100), missing }
}

// Fast path for e2e setup: complete units through the REAL backend API (start -> answer practice -> pass the challenge), using the
// answer table exported from the LOCAL scratch database (export_answers.py). Used only to reach later parts of the course quickly.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
export const ANSWERS = JSON.parse(readFileSync(join(here, 'answers.json'), 'utf8'))

function find(prompt, options) {
  const optset = options.map((o) => o.text).sort().join('||')
  const hit = Object.values(ANSWERS).find((v) => v && v.prompt === prompt && v.optset === optset)
  if (!hit) throw new Error(`no answer-table entry for: ${prompt}`)
  return hit
}

/** Builds the API answer payload for one served question. */
export function payloadFor(question) {
  const a = find(question.prompt, question.options)
  const byText = (side) => new Map(question.options.filter((o) => (side ? o.side === side : true)).map((o) => [o.text, o.id]))
  if (a.type === 'multiple_choice' || a.type === 'image_selection' || a.type === 'listening') return { option_id: byText().get(a.correct) }
  if (a.order) {
    const m = byText()
    return { option_ids: a.order.map((t) => m.get(t)) }
  }
  const left = byText('left')
  const right = byText('right')
  return { pairs: a.pairs.map(([l, r]) => ({ left_id: left.get(l), right_id: right.get(r) })) }
}

/** Completes a unit: practice answers (idempotent keys) and a passing challenge. Returns the challenge result. */
export async function solveUnit(api, base, unitId) {
  const call = async (method, path, data) => {
    const r = await api.fetch(`${base}/api${path}`, { method, data })
    const body = await r.json().catch(() => null)
    if (!r.ok()) throw new Error(`${method} ${path} -> ${r.status()} ${JSON.stringify(body)}`)
    return body
  }
  await call('POST', `/units/${unitId}/start`)
  const practice = await call('GET', `/units/${unitId}/questions?challenge=false`)
  for (const q of practice) await call('POST', `/questions/${q.id}/answer`, { submission_id: crypto.randomUUID(), answer: payloadFor(q) })
  const challenge = await call('GET', `/units/${unitId}/questions?challenge=true`)
  if (!challenge.length) return call('POST', `/units/${unitId}/complete`)
  return call('POST', `/units/${unitId}/challenge`, {
    attempt_id: crypto.randomUUID(),
    answers: challenge.map((q) => ({ question_id: q.id, answer: payloadFor(q) })),
  })
}

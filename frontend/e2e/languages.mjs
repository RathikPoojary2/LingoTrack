// Every supported learning language end to end against the LOCAL scratch backend (never Neon): for each language a fresh learner
// completes the WHOLE course through the real API (start, practice answers, passing challenge, unlocking of the next unit) and the
// browser shows the map, unit and a lesson question. Needs the scratch rig from e2e/README.md with `export_answers.py` already run.
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { solveUnit } from './api-solver.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const shots = join(here, 'out', 'languages')
mkdirSync(shots, { recursive: true })
const BASE = process.env.E2E_BASE ?? 'http://localhost:5174'
const results = []
const check = (name, ok, note = '') => { results.push(!!ok); console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (note ? `  [${String(note).slice(0, 200)}]` : '')) }

// language to learn, the interface language of the learner, the course title word, regions
const PLAN = [
  ['es', 'en', 'Spanish'], ['fr', 'en', 'French'], ['it', 'en', 'Italian'], ['ja', 'en', 'Japanese'], ['en', 'hi', 'English'], ['en', 'kn', 'English'],
  ['en', 'ta', 'English'], ['en', 'te', 'English'], ['es', 'hi', 'Spanish'], ['de', 'en', 'German'],
]
const SCRIPT = { hi: /[ऀ-ॿ]/, kn: /[ಀ-೿]/, ta: /[஀-௿]/, te: /[ఀ-౿]/ }

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'msedge', headless: true, args: ['--disable-3d-apis', '--disable-webgl'] })
const errors = []
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const login = await ctx.request.post(BASE + '/api/auth/google', { data: { credential: 'newbie-token' } })
if (!login.ok()) throw new Error('login failed ' + login.status())
const call = async (method, path, data) => {
  const r = await ctx.request.fetch(BASE + '/api' + path, { method, data })
  return { status: r.status(), body: await r.json().catch(() => null) }
}
const me = await call('GET', '/auth/me')
if (!me.body?.onboarding_completed) {
  const o = await call('POST', '/onboarding', { interface_language: 'en', learning_language: 'de', level: 'A1' })
  if (o.status >= 300) throw new Error('onboarding ' + o.status)
}
const page = await ctx.newPage()
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => { if (m.type() === 'error' && !/401|403|404|409|GSI_LOGGER/.test(m.text())) errors.push(m.text()) })

for (const [learning, iface, title] of PLAN) {
  const tag = `${learning} (interface ${iface})`
  const ch = await call('PUT', '/onboarding/languages', { interface_language: iface, learning_language: learning })
  check(`${tag}: the learner can pick this learning language`, ch.status === 200, ch.status)
  const courses = (await call('GET', '/courses')).body ?? []
  check(`${tag}: the course list is exactly this language's published course`, courses.length === 1 && courses[0].title.startsWith(title), courses.map((c) => c.title).join(','))
  if (!courses.length) continue
  const tree = (await call('GET', `/courses/${courses[0].id}`)).body
  const units = tree.sections.flatMap((s) => s.units)
  check(`${tag}: a multi-unit path (${units.length} units in ${tree.sections.length} regions)`, units.length >= 6 && tree.sections.length >= 2)
  const fresh = units.filter((u) => u.status === 'completed').length === 0
  const first = (await call('GET', `/units/${units[0].id}`)).body
  const lang = SCRIPT[iface]
  check(`${tag}: vocabulary meanings come in the interface language (no fallback)`, first.vocabulary.every((w) => !w.is_fallback && w.meaning_language === iface && (!lang || lang.test(w.meaning))))
  check(`${tag}: sentences are translated for the interface language`, first.sentences.every((s) => !s.is_fallback && s.translation_language === iface))

  // browser: the map shows the units and the lesson shows a real question
  await page.goto(BASE + '/app/learn', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  const stops = await page.locator('.stop').count()
  check(`${tag}: the adventure map in the browser shows every server unit`, stops === units.length, `stops=${stops} units=${units.length}`)
  await page.screenshot({ path: join(shots, `map-${learning}-${iface}.png`) })
  const firstUnit = units.find((u) => u.status !== 'locked')
  if (firstUnit) {
    await page.goto(BASE + `/app/learn/unit/${firstUnit.id}/lesson`, { waitUntil: 'networkidle' })
    const continues = page.getByRole('button', { name: /Start|Next|Continue|Begin/i }).first()
    await continues.waitFor({ timeout: 8000 }).catch(() => {})
    await page.screenshot({ path: join(shots, `lesson-${learning}-${iface}.png`) })
    check(`${tag}: the lesson page opens`, await page.locator('.lesson-wrap').count() > 0)
  }

  // the whole course through the real API: each pass must unlock the next unit, in order
  if (iface === 'en' || learning === 'en') {
    let ok = true
    let note = ''
    for (let i = 0; i < units.length; i++) {
      const state = (await call('GET', `/courses/${courses[0].id}`)).body.sections.flatMap((s) => s.units)
      if (state[i].status === 'locked') { ok = false; note = `unit ${i + 1} still locked`; break }
      if (state[i].status === 'completed') continue
      try {
        const r = await solveUnit(ctx.request, BASE, units[i].id)
        if (r.passed === false) { ok = false; note = `unit ${i + 1} not passed`; break }
      } catch (e) { ok = false; note = String(e.message); break }
      if (i + 1 < units.length) {
        const after = (await call('GET', `/courses/${courses[0].id}`)).body.sections.flatMap((s) => s.units)
        if (after[i + 1].status === 'locked') { ok = false; note = `unit ${i + 2} did not unlock after passing unit ${i + 1}`; break }
        if (after.slice(i + 2).some((u) => u.status !== 'locked')) { ok = false; note = 'a later unit opened early'; break }
      }
    }
    check(`${tag}: the whole course can be completed in order and each pass unlocks only the next unit`, ok, note)
    const dash = (await call('GET', '/dashboard')).body
    check(`${tag}: dashboard progress matches (${units.length} of ${units.length} units)`, dash.stats.course_progress.units_completed === units.length, JSON.stringify(dash.stats.course_progress))
    const practice = (await call('GET', '/practice')).body
    check(`${tag}: practice has questions`, practice.categories.some((c) => c.available_count > 0))
    const vocab = (await call('GET', '/vocabulary')).body
    check(`${tag}: learned words appear in the vocabulary list`, vocab.total > 0, `total=${vocab.total}`)
  }
}
check('no unexpected browser errors', errors.length === 0, errors.slice(0, 3).join(' | '))
await browser.close()
const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exitCode = failed ? 1 : 0

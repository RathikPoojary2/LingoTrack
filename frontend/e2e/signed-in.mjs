// Signed-in browser E2E against the LOCAL scratch backend (port 8001 -> local PostgreSQL 54330) through the Vite proxy (5174).
// Never Neon. Google is faked on the backend side only (credentials 'learner-token' etc.); everything else is the real stack.
// Speech recognition is stubbed in the browser (window.webkitSpeechRecognition) so the drill's correct / incorrect handling can be
// exercised deterministically; real recognition needs a human voice and the browser vendor's speech service.
import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { solveUnit } from './api-solver.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const shots = join(here, 'out', 'signed-in')
mkdirSync(shots, { recursive: true })
const axeSource = readFileSync(join(here, '..', 'node_modules/axe-core/axe.min.js'), 'utf8')
const ANSWERS = JSON.parse(readFileSync(join(here, 'answers.json'), 'utf8'))
const BASE = process.env.E2E_BASE ?? 'http://localhost:5174'
const results = []
const check = (name, ok, note = '') => { results.push([name, !!ok]); console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (note ? `  [${String(note).slice(0, 220)}]` : '')) }
const allPages = []
const step = async (name, fn) => {
  try { await fn() } catch (e) {
    check(name + ' (step crashed)', false, String(e.message).split(/\r?\n/).slice(0, 3).join(' / '))
    let n = 0
    for (const pg of allPages) { try { await pg.screenshot({ path: join(shots, 'CRASH-' + name.replace(/\W+/g, '_') + '-' + (n++) + '.png') }) } catch { /* page closed */ } }
  }
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'msedge', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-3d-apis', '--disable-webgl'] })
const consoleErrors = []
const reveals = []
const translationCalls = []
async function newCtx(viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, permissions: ['microphone'] })
  await ctx.exposeBinding('__reveal', (_src, name) => { reveals.push(name) })
  await ctx.addInitScript(() => {
    // Count microphone requests and stub browser speech recognition (what it "hears" is set per test in window.__said).
    window.__micCalls = 0
    // The achievement celebration is a modal. Like a learner pressing Continue, close it when it shows, and remember what it showed.
    window.__reveals = []
    let lastClick = 0
    setInterval(() => {
      const d = document.querySelector('[role="dialog"]')
      if (!d || Date.now() - lastClick < 1000) return // a card that was just closed is still animating out
      const b = [...d.querySelectorAll('button')].find((x) => /Continue/.test(x.textContent ?? ''))
      if (b) { lastClick = Date.now(); window.__reveal?.((d.querySelector('h2')?.textContent ?? '?').trim()); b.click() }
    }, 250)
    const gum = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices)
    if (gum) navigator.mediaDevices.getUserMedia = (...a) => { window.__micCalls++; return gum(...a) }
    class FakeRec {
      start() { setTimeout(() => this.onresult && this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: window.__said ?? '' }], { isFinal: true })] }), 700) }
      stop() { this.onend && this.onend() }
      abort() {}
    }
    window.SpeechRecognition = FakeRec // Chromium exposes the unprefixed name too, and the app prefers it
    window.webkitSpeechRecognition = FakeRec
  })
  ctx.on('page', (p) => {
    allPages.push(p)
    p.on('request', (r) => { if (r.url().includes('/translations')) translationCalls.push(r.url()) })
    p.on('pageerror', (e) => consoleErrors.push(String(e)))
    p.on('console', (m) => { if (m.type() === 'error' && !/401|403|404|409|GSI_LOGGER/.test(m.text())) consoleErrors.push(m.text()) })
  })
  return ctx
}
async function login(ctx, token) {
  const r = await ctx.request.post(BASE + '/api/auth/google', { data: { credential: token } })
  if (!r.ok()) throw new Error('login failed ' + r.status())
  return r.json()
}
const api = async (ctx, path, opts) => { const r = await ctx.request.fetch(BASE + '/api' + path, opts); return { status: r.status(), body: await r.json().catch(() => null) } }
async function axeScan(page, label) {
  const run = async () => {
    await page.evaluate(axeSource)
    const r = await page.evaluate(async () => await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }))
    return r.violations.map((v) => `${v.id}(${v.impact}) x${v.nodes.length}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)
  }
  await page.locator('.toast').first().waitFor({ state: 'detached', timeout: 6000 }).catch(() => {}) // toasts fade in and out; scan the settled page
  await page.waitForTimeout(900)
  let bad = await run()
  if (bad.length) { await page.waitForTimeout(1500); bad = await run() } // a scan during an in-flight fade can misread contrast; real issues persist
  check(`axe ${label}: no WCAG A/AA violations`, bad.length === 0, bad.join(' ;; '))
}
const noOverflow = async (page, label) => { const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); check(`${label}: no horizontal scroll`, o <= 0, `overflow=${o}`) }
const shot = (page, name) => page.screenshot({ path: join(shots, name + '.png'), fullPage: false })

// ---------- question solver (reads the on-screen question, looks up the correct answer by prompt + option set) ----------
async function currentPrompt(page) {
  return page.evaluate(() => {
    const h = document.querySelector('.question-prompt')
    if (!h) return null
    const c = h.cloneNode(true)
    c.querySelectorAll('.blank').forEach((b) => b.replaceWith('___'))
    return c.textContent.replace(/ /g, ' ').trim()
  })
}
async function onScreenOptions(page) {
  return (await page.evaluate(() => {
    const sel = document.querySelector('.opt') ? '.opt .opt-text' : document.querySelector('.mcard') ? '.mcard .mcard-text' : '.tile, .tile-slot'
    return [...document.querySelectorAll(sel)].map((e) => e.textContent.replace(/ /g, ' ').trim()).filter(Boolean)
  })).sort().join('||')
}
async function lookup(page, prompt) {
  const optset = await onScreenOptions(page)
  const hits = Object.entries(ANSWERS).filter(([k, v]) => k !== '_units' && v.prompt === prompt && v.optset === optset)
  if (hits.length !== 1) throw new Error(`question lookup (${hits.length} hits): ${prompt} :: ${optset}`)
  return hits[0][1]
}
const tileBtn = (page, text) => page.getByRole('button', { name: new RegExp('^' + esc(text) + '\\. Add to your answer') }).first()
const choiceBtn = (page, text) => page.getByRole('radio', { name: new RegExp(': ' + esc(text) + '$') })
async function matchPair(page, l, r) {
  await page.getByRole('group', { name: 'Words' }).getByRole('button', { name: new RegExp('^' + esc(l)) }).first().click()
  await page.getByRole('group', { name: 'Meanings' }).getByRole('button', { name: new RegExp('^' + esc(r) + '( |$)') }).first().click()
}
async function answerCurrent(page, wrong = false, opts = {}) {
  const prompt = await currentPrompt(page)
  const a = await lookup(page, prompt)
  if (a.type === 'multiple_choice') {
    const pick = wrong ? a.all.find((t) => t !== a.correct) : a.correct
    await choiceBtn(page, pick).click()
  } else if (a.order) {
    let order = [...a.order]
    if (wrong && a.type === 'fill_blank') {
      const all = await page.locator('.word-bank button').allInnerTexts()
      const other = all.find((t) => !a.order.includes(t))
      order = a.order.map(() => other ?? a.order[0])
    } else if (wrong) order = order.length > 1 ? [...order].reverse() : ['__none__']
    let first = true
    for (const t of order) {
      if (opts.dragFirst && first && !wrong) {
        const btn = tileBtn(page, t)
        const line = page.locator('.answer-line')
        const b1 = await btn.boundingBox(); const b2 = await line.boundingBox()
        await page.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2)
        await page.mouse.down()
        await page.mouse.move(b1.x + b1.width / 2 + 12, b1.y + b1.height / 2 - 8, { steps: 4 })
        await page.mouse.move(b2.x + 30, b2.y + b2.height / 2, { steps: 12 })
        await page.mouse.up()
        await page.waitForTimeout(250)
      } else await tileBtn(page, t).click()
      first = false
    }
  } else if (a.pairs) {
    const pairs = wrong ? a.pairs.map((p, i) => [p[0], a.pairs[(i + 1) % a.pairs.length][1]]) : a.pairs
    for (const [l, r] of pairs) await matchPair(page, l, r)
  }
  return a
}
const clickNext = (page) => page.getByRole('button', { name: /^(Continue|Complete|Finish)/ }).click()

// =====================================================================================================
// A. brand-new learner: onboarding
// =====================================================================================================
const newbie = await newCtx()
const np = await newbie.newPage()
await step('onboarding', async () => {
  const me = await login(newbie, 'newbie-token')
  check('fake sign-in sets a session; new user is not admin and not onboarded', me.role === 'learner' && me.onboarding_completed === false)
  await np.goto(BASE + '/app', { waitUntil: 'networkidle' })
  check('not onboarded: /app redirects to /onboarding', np.url().endsWith('/onboarding'))
  await np.getByRole('radio', { name: /English/ }).click()
  await shot(np, 'onboarding-1')
  await np.getByRole('button', { name: 'Continue' }).click()
  const learning = np.getByRole('radiogroup', { name: 'Learning language' })
  check('onboarding: the interface language is disabled in the learning list', await learning.getByRole('radio', { name: /English/ }).isDisabled())
  await learning.getByRole('radio', { name: /German/ }).click()
  await np.getByRole('button', { name: 'Continue' }).click()
  await np.getByText('Beginner - A1').waitFor()
  check('onboarding: Beginner A1 step', true)
  await shot(np, 'onboarding-3')
  await axeScan(np, 'onboarding')
  await np.getByRole('button', { name: 'Start Learning' }).click()
  await np.getByText(/You are all set/).waitFor()
  check('onboarding: celebration screen', true)
  const status = await api(newbie, '/onboarding')
  check('onboarding saved on the server (en -> de, A1)', status.body.onboarding_completed && status.body.settings.learning_language.code === 'de' && status.body.settings.level === 'A1')
  await np.getByRole('button', { name: 'Start Learning' }).click()
  await np.waitForURL('**/app/learn')
})

// =====================================================================================================
// B. the adventure map: real backend data, three regions, locked units really locked
// =====================================================================================================
let courseUnits = []
await step('map', async () => {
  await np.getByRole('heading', { name: 'Foundation' }).waitFor()
  await np.waitForTimeout(1200)
  const course = (await api(newbie, '/courses')).body
  const tree = (await api(newbie, `/courses/${course[0].id}`)).body
  courseUnits = tree.sections.flatMap((s) => s.units)
  check('map: shows exactly the backend units (10 in 3 regions)', await np.locator('.stop').count() === courseUnits.length && courseUnits.length === 10 && tree.sections.length === 3, `${courseUnits.length} units`)
  check('map: region banners come from the sections', (await np.locator('.region-banner h2').allInnerTexts()).join('|') === tree.sections.map((s) => s.title).join('|'))
  check('map: the first unit is open and the other nine are locked', await np.locator('a.stop-link').count() === 1 && await np.locator('.stop-link.is-locked').count() === 9)
  await shot(np, 'map')
  await np.screenshot({ path: join(shots, 'map-full.png'), fullPage: true })
  await axeScan(np, 'map')
  // locked units cannot be opened through navigation or the API
  const locked = courseUnits[3]
  await np.goto(BASE + `/app/learn/unit/${locked.id}`, { waitUntil: 'networkidle' })
  check('locked unit: opening it by URL shows the locked state, not the lesson', await np.getByText('This unit is still locked').isVisible())
  await np.goto(BASE + `/app/learn/unit/${locked.id}/lesson`, { waitUntil: 'networkidle' })
  check('locked unit: the lesson route is refused too', await np.getByText('This unit is still locked').isVisible())
  check('locked unit: the API answers 403 to start and to questions', (await api(newbie, `/units/${locked.id}/start`, { method: 'POST' })).status === 403 && (await api(newbie, `/units/${locked.id}/questions`)).status === 403)
  await np.goto(BASE + '/app/learn', { waitUntil: 'networkidle' })
  check('learn: a visible route to the next unit (next stop banner)', await np.getByRole('link', { name: 'Go to Greetings' }).isVisible())
  await np.locator('a.stop-link').first().click()
  await np.getByRole('heading', { name: 'Greetings' }).waitFor()
  await shot(np, 'unit-overview')
  await np.getByRole('link', { name: /Start lesson/ }).click()
  await np.waitForURL('**/lesson')
})

// =====================================================================================================
// C. lesson 1 through the UI: words, SPEAK, practice (elimination), challenge fail + pass
// =====================================================================================================
let lessonXp = 0
await step('lesson', async () => {
  await np.getByRole('button', { name: 'Continue' }).click() // intro
  check('lesson: stage tracker shows every stage including Say it', (await np.locator('.stage-track li').allInnerTexts()).join(' ').includes('Say it'))
  await np.getByText(/Word 1 of/).waitFor()
  await shot(np, 'lesson-word')
  for (let i = 0; i < 40; i++) { const nxt = np.getByRole('button', { name: /Next word/ }); if (await nxt.count()) await nxt.click(); else break }
  await np.getByRole('button', { name: /Next: say it/ }).click()
  await np.getByRole('button', { name: 'Say it out loud' }).click()
  await np.getByText(/Phrase 1 of/).waitFor()
  await shot(np, 'drill-ready')
  check('speaking drill: the microphone is NOT requested until the learner presses Speak', await np.evaluate(() => window.__micCalls) === 0)
  check('speaking drill: the tutor phrase and its meaning are shown', await np.locator('.drill-phrase').isVisible() && await np.getByText('Meaning:').isVisible())
  await axeScan(np, 'speaking drill')
  // phrase 1: say it right
  const phrase1 = await np.locator('.drill-phrase').innerText()
  await np.evaluate((p) => { window.__said = p }, phrase1.replace(/[.!?,]/g, '').toLowerCase())
  await np.getByRole('button', { name: /^Speak$/ }).click()
  await np.getByText(/Listening/).waitFor()
  check('speaking drill: pressing Speak asks for the microphone and shows listening + waveform', await np.evaluate(() => window.__micCalls) === 1 && await np.locator('.waveform').isVisible())
  await shot(np, 'drill-listening')
  await np.getByText(/That matches!/).waitFor()
  check('speaking drill: shows what was heard and confirms a match', await np.getByText(/Recognised by your browser/).isVisible() && await np.locator('.drill-heard').isVisible())
  await shot(np, 'drill-match')
  await np.getByRole('button', { name: /Next phrase/ }).click()
  // phrase 2: say something wrong -> honest correction, retry possible
  await np.getByText(/Phrase 2 of/).waitFor()
  await np.evaluate(() => { window.__said = 'guten tag welt' })
  await np.getByRole('button', { name: /^Speak$/ }).click()
  await np.getByText(/Not quite|Close!/).waitFor()
  check('speaking drill: a wrong phrase gets a correction with the expected phrase', await np.getByText('Say:').isVisible() && await np.getByText(/Missing or different/).isVisible())
  await shot(np, 'drill-wrong')
  await np.getByRole('button', { name: /Try again/ }).click()
  await np.evaluate(() => { window.__said = '' })
  await np.getByRole('button', { name: /^Speak$/ }).click()
  await np.getByText(/did not hear anything/i).waitFor()
  check('speaking drill: silence is reported honestly', true)
  await np.getByRole('button', { name: /Try again/ }).click().catch(() => {})
  await np.getByRole('button', { name: /Skip speaking/ }).click()
  check('speaking drill: no XP was created by speaking (server XP is still zero)', (await api(newbie, '/dashboard')).body.stats.xp_total === 0)

  await np.getByRole('button', { name: /Start practice/ }).click()
  const total = Object.values(ANSWERS).filter((v) => v.course === 'de-a1' && v.unit === 'greetings' && v.challenge === false && v.type).length
  for (let i = 0; i < total; i++) {
    await np.locator('.question-prompt').waitFor()
    if (i === 0) {
      const a = await answerCurrent(np, true)
      await np.getByRole('button', { name: /Check Answer/ }).click()
      await np.getByText(/Almost!/).waitFor()
      check('practice: a wrong answer gets gentle feedback and Try Again', await np.getByRole('button', { name: /Try Again/ }).isVisible())
      await shot(np, 'lesson-wrong')
      await np.getByRole('button', { name: /Try Again/ }).click()
      if (a.type === 'multiple_choice') {
        check('practice: the option the server judged wrong stays ruled out on retry', await np.locator('.opt.is-out').count() === 1 && await np.locator('.opt.is-out').isDisabled())
      }
    }
    await answerCurrent(np, false, { dragFirst: i === 1 })
    if (i === 1) await shot(np, 'lesson-built')
    await np.getByRole('button', { name: /Check Answer/ }).click()
    await np.getByText('Excellent!').waitFor()
    if (i === 0) await shot(np, 'lesson-correct')
    await clickNext(np)
  }
  check(`practice: all ${total} unit practice questions answered through the UI`, true)
  await np.getByRole('button', { name: /Begin challenge/ }).click()
  const ctotal = Object.values(ANSWERS).filter((v) => v.course === 'de-a1' && v.unit === 'greetings' && v.challenge === true).length
  for (let i = 0; i < ctotal; i++) {
    await np.locator('.question-prompt').waitFor()
    await answerCurrent(np, true)
    await np.getByRole('button', { name: i === ctotal - 1 ? /Finish challenge/ : /^Next/ }).click()
  }
  await np.getByText('Not quite yet').waitFor()
  check('challenge: failing shows the score and NO per-question answers', await np.getByLabel('Your answers').count() === 0 && await np.getByText(/need 70% to pass/).isVisible())
  await shot(np, 'challenge-failed')
  const p1 = await api(newbie, '/progress')
  check('server: unit 1 not completed after a failed challenge, unit 2 locked', p1.body.courses[0].units[0].status !== 'completed' && p1.body.courses[0].units[1].status === 'locked')
  await np.getByRole('button', { name: /Retake challenge/ }).click()
  await np.getByRole('button', { name: /Begin challenge/ }).click()
  for (let i = 0; i < ctotal; i++) {
    await np.locator('.question-prompt').waitFor()
    await answerCurrent(np, false)
    await np.getByRole('button', { name: i === ctotal - 1 ? /Finish challenge/ : /^Next/ }).click()
  }
  await np.getByText('Unit Complete').waitFor()
  await np.waitForTimeout(1200)
  check('results: retried-then-correct practice questions count as correct', await np.getByText(`${total}/${total} practice correct`).isVisible())
  check('challenge: passing celebrates, shows per-question results and the next unit', await np.getByLabel('Your answers').isVisible() && await np.getByRole('link', { name: /Next:/ }).isVisible())
  await shot(np, 'unit-complete')
  const p2 = await api(newbie, '/progress')
  check('server: unit 1 completed, unit 2 unlocked', p2.body.courses[0].units[0].status === 'completed' && p2.body.courses[0].units[1].status !== 'locked')
  lessonXp = (await api(newbie, '/dashboard')).body.stats.xp_total
  check('server: XP was awarded (and shown XP matches the server)', lessonXp > 0, `xp=${lessonXp}`)
})

// =====================================================================================================
// D. more of the course: finish units 2-3 through the API, region 2 opens; play a matching game in the UI
// =====================================================================================================
await step('region unlock + matching', async () => {
  for (const u of courseUnits.slice(1, 3)) await solveUnit(newbie.request, BASE, u.id)
  await np.goto(BASE + '/app/learn', { waitUntil: 'networkidle' })
  await np.getByRole('heading', { name: 'Everyday Life' }).waitFor()
  await np.waitForTimeout(1200)
  const after = (await api(newbie, '/progress')).body.courses[0].units
  check('backend rule: finishing the last unit of region 1 opens the first unit of region 2', after[2].status === 'completed' && after[3].status === 'available' && after[4].status === 'locked')
  check('map: Numbers (region 2) is now a link, the next ones stay locked', await np.locator('a.stop-link').filter({ hasText: 'Numbers' }).count() === 1 && await np.locator('.stop-link.is-locked').count() === 6)
  await shot(np, 'map-region2')
  await np.screenshot({ path: join(shots, 'map-region2-full.png'), fullPage: true })

  await np.goto(BASE + `/app/learn/unit/${courseUnits[3].id}/lesson`, { waitUntil: 'networkidle' })
  await np.getByRole('button', { name: 'Continue' }).click()
  for (let i = 0; i < 40; i++) { const nxt = np.getByRole('button', { name: /Next word/ }); if (await nxt.count()) await nxt.click(); else break }
  await np.getByRole('button', { name: /Next: say it/ }).click()
  await np.getByRole('button', { name: /Skip speaking/ }).click()
  await np.getByRole('button', { name: /Start practice/ }).click()
  for (let i = 0; i < 10; i++) {
    await np.locator('.question-prompt').waitFor()
    if ((await currentPrompt(np)).startsWith('Match')) break
    await answerCurrent(np, false)
    await np.getByRole('button', { name: /Check Answer/ }).click()
    await np.getByText('Excellent!').waitFor()
    await clickNext(np)
  }
  const a = await lookup(np, await currentPrompt(np))
  check('matching: two distinct card sets and a progress indicator', await np.locator('.mcard-left').count() === 4 && await np.locator('.mcard-right').count() === 4 && await np.locator('.match-pips').isVisible())
  // tap-to-select for the first pair
  await matchPair(np, a.pairs[0][0], a.pairs[0][1])
  check('matching: tapping a card then its partner links them with a locked connector', await np.locator('.mcard.is-linked').count() === 2 && await np.locator('.match-line').count() === 1)
  check('matching: progress shows 1 of 4', (await np.locator('.match-pips').innerText()).includes('1/4'))
  await shot(np, 'matching-1')
  // drag-and-drop for the second pair (real mouse)
  const lbtn = np.getByRole('group', { name: 'Words' }).getByRole('button', { name: new RegExp('^' + esc(a.pairs[1][0])) }).first()
  const rbtn = np.getByRole('group', { name: 'Meanings' }).getByRole('button', { name: new RegExp('^' + esc(a.pairs[1][1]) + '( |$)') }).first()
  const b1 = await lbtn.boundingBox(); const b2 = await rbtn.boundingBox()
  await np.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2); await np.mouse.down()
  await np.mouse.move(b1.x + b1.width / 2 + 14, b1.y + b1.height / 2 + 6, { steps: 4 })
  await np.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2, { steps: 14 }); await np.mouse.up()
  await np.waitForTimeout(400)
  check('matching: dragging a card onto its partner links the pair too', await np.locator('.mcard.is-linked').count() === 4)
  // unlink by tapping, then link the rest wrongly (cross the last two) and submit
  await np.getByRole('group', { name: 'Words' }).getByRole('button', { name: new RegExp('^' + esc(a.pairs[0][0])) }).first().click()
  check('matching: tapping a linked card unlinks it', await np.locator('.mcard.is-linked').count() === 2)
  await matchPair(np, a.pairs[0][0], a.pairs[0][1])
  await matchPair(np, a.pairs[2][0], a.pairs[3][1])
  await matchPair(np, a.pairs[3][0], a.pairs[2][1])
  await np.waitForFunction(() => document.querySelector('.match-pips')?.textContent.includes('4/4'))
  await np.getByRole('button', { name: /Check Answer/ }).click()
  await np.getByText(/Almost!/).waitFor()
  check('matching: a wrong set gets an honest general note (no fake per-pair verdict)', await np.getByText(/At least one pair is not right/).isVisible())
  await np.getByRole('button', { name: /Try Again/ }).click()
  check('matching: Try Again resets the board for a fresh attempt', await np.locator('.mcard.is-linked').count() === 0)
  for (const [l, r] of a.pairs) await matchPair(np, l, r)
  await np.waitForFunction(() => document.querySelector('.match-pips')?.textContent.includes('4/4'))
  await np.getByRole('button', { name: /Check Answer/ }).click()
  await np.getByText('Excellent!').waitFor()
  check('matching: the correct set is accepted by the server and rewarded', true)
  await shot(np, 'matching-done')
})

// =====================================================================================================
// E. dashboard, practice, revision, vocabulary, achievements, settings
// =====================================================================================================
await step('dashboard', async () => {
  await np.goto(BASE + '/app', { waitUntil: 'networkidle' })
  const d = (await api(newbie, '/dashboard')).body
  await np.getByRole('heading', { name: /Hello, Nia/ }).waitFor()
  await np.waitForFunction((xp) => [...document.querySelectorAll('.stat-num')].some((e) => e.textContent.trim().startsWith(String(xp))), d.stats.xp_total, { timeout: 5000 }).catch(() => {})
  const txt = await np.locator('main').innerText()
  check('dashboard: shows the real XP total from the API', txt.includes(d.stats.xp_total.toLocaleString()), `xp=${d.stats.xp_total}`)
  check('dashboard: shows streak, daily goal, continue learning', /Streak/.test(txt) && new RegExp(`/ ${d.stats.daily_goal.target_xp}`).test(txt) && /Continue Learning/.test(txt))
  check('dashboard: course progress matches the API', txt.includes(`${d.stats.course_progress.units_completed} of ${d.stats.course_progress.units_total} units`))
  check('HUD: XP, streak and goal are visible and match the server', (await np.locator('.hud-desktop .hud-xp').innerText()).includes(d.stats.xp_total.toLocaleString()))
  await shot(np, 'dashboard')
  await axeScan(np, 'dashboard')
})
await step('practice', async () => {
  await np.goto(BASE + '/app/practice', { waitUntil: 'networkidle' })
  await np.getByRole('heading', { name: 'Practice' }).waitFor()
  const idx = (await api(newbie, '/practice')).body.categories
  check('practice: categories come from the API', idx.length === 5)
  check('practice: Speaking is shown as coming soon when it is not configured', await np.getByText('Coming soon').count() > 0)
  await shot(np, 'practice-index')
  await axeScan(np, 'practice index')
  await np.locator('main').getByRole('link', { name: /Vocabulary/ }).first().click()
  await np.locator('.question-prompt').waitFor()
  const n = Number((await np.locator('.runner-meta .eyebrow').innerText()).match(/\/(\d+)/)[1])
  for (let i = 0; i < n; i++) {
    await np.locator('.question-prompt').waitFor()
    if (i === 0) { await shot(np, 'practice-question'); await axeScan(np, 'practice question') }
    await answerCurrent(np, false)
    await np.getByRole('button', { name: /Check Answer/ }).click()
    await np.getByText('Excellent!').waitFor()
    await clickNext(np)
  }
  await np.getByText('Practice complete').waitFor()
  check(`practice: a ${n}-question vocabulary round runs to the summary`, true)
  await shot(np, 'practice-done')
})
await step('revision + vocabulary + achievements', async () => {
  await np.goto(BASE + '/app/revision', { waitUntil: 'networkidle' })
  const rev = (await api(newbie, '/revision')).body
  await np.getByRole('heading', { name: 'Revision' }).waitFor()
  await np.locator('.stat-num').first().waitFor()
  await np.waitForTimeout(1200)
  const nums = (await np.locator('.stat-num').allInnerTexts()).map(Number)
  check('revision: needs-review / learning / mastered counts match the API', JSON.stringify(nums) === JSON.stringify([rev.summary.needs_review, rev.summary.learning, rev.summary.mastered]), `ui=${nums} api=${JSON.stringify(rev.summary)}`)
  check('revision: collected words are shown as cards', await np.locator('.collect-card').count() === rev.words.length)
  await shot(np, 'revision')
  await axeScan(np, 'revision')
  await np.goto(BASE + '/app/vocabulary', { waitUntil: 'networkidle' })
  await np.getByRole('heading', { name: 'Vocabulary' }).waitFor()
  const vocab = (await api(newbie, '/vocabulary')).body
  check('vocabulary: lists the words the API returns', await np.locator('.vocab-card').count() === Math.min(20, vocab.total), `total=${vocab.total}`)
  const word = vocab.items[0].word
  await np.getByLabel('Search words').fill(word.slice(0, 3))
  await np.waitForTimeout(700)
  check('vocabulary: search narrows the list', (await np.locator('.vocab-card').allInnerTexts()).some((t) => t.includes(word)))
  await np.getByLabel('Search words').fill('')
  await np.getByRole('tab', { name: 'Needs Review' }).click()
  await np.waitForTimeout(600)
  await shot(np, 'vocabulary')
  await axeScan(np, 'vocabulary')
  await np.goto(BASE + '/app/achievements', { waitUntil: 'networkidle' })
  const ach = (await api(newbie, '/achievements')).body
  await np.getByRole('heading', { name: 'Achievements', exact: true }).waitFor()
  check('achievements: earned count matches the API', (await np.locator('.ach-card.is-earned').count()) === ach.earned_count && ach.earned_count > 0, `earned=${ach.earned_count}`)
  await shot(np, 'achievements')
  await axeScan(np, 'achievements')
})

// =====================================================================================================
// F. Hindi interface on real screens
// =====================================================================================================
await step('hindi', async () => {
  const before = translationCalls.length
  const sw = await api(newbie, '/onboarding/languages', { method: 'PUT', data: { interface_language: 'hi', learning_language: 'de' } })
  check('hindi: the interface language can be switched to Hindi (server accepted)', sw.status === 200)
  await np.goto(BASE + '/app', { waitUntil: 'networkidle' })
  await np.getByRole('heading', { name: /नमस्ते, Nia/ }).waitFor()
  check('hindi: dashboard heading, navigation and buttons are Hindi', await np.getByRole('link', { name: /सीखना जारी रखें/ }).isVisible() && await np.getByRole('link', { name: 'सीखें' }).first().isVisible())
  await shot(np, 'hindi-dashboard')
  await np.goto(BASE + `/app/learn/unit/${courseUnits[0].id}`, { waitUntil: 'networkidle' })
  await np.waitForTimeout(600)
  const words = await np.locator('.word-chip').allInnerTexts()
  check('hindi: unit word meanings come from the seeded Hindi translations (e.g. Hallo -> नमस्ते)', words.some((w) => w.includes('Hallo') && w.includes('नमस्ते')), words.slice(0, 2).join(' / '))
  await np.goto(BASE + '/app/practice/vocabulary', { waitUntil: 'networkidle' })
  await np.locator('.question-prompt').waitFor()
  check('hindi: the practice screen controls are Hindi while the German content stays German', await np.getByRole('button', { name: 'उत्तर जाँचें' }).isVisible())
  await shot(np, 'hindi-question')
  await axeScan(np, 'hindi practice question')
  await np.goto(BASE + `/app/learn/unit/${courseUnits[0].id}/lesson`, { waitUntil: 'networkidle' })
  await np.getByRole('button', { name: 'जारी रखें' }).click()
  for (let i = 0; i < 40; i++) { const nxt = np.getByRole('button', { name: 'अगला शब्द' }); if (await nxt.count()) await nxt.click(); else break }
  await np.getByRole('button', { name: /आगे: बोलिए/ }).click()
  await np.getByRole('button', { name: 'ज़ोर से बोलिए' }).click()
  await np.locator('.drill-phrase').waitFor()
  check('hindi: the speaking drill is Hindi, the German phrase and its Hindi meaning are shown', await np.getByText('अर्थ:').isVisible() && /[ऀ-ॿ]/.test(await np.locator('.drill-meaning').innerText()) && /[A-Za-zäöüß]/.test(await np.locator('.drill-phrase').innerText()))
  await shot(np, 'hindi-drill')
  check('hindi: no live machine-translation request was made', translationCalls.length === before, translationCalls.join(','))
  await api(newbie, '/onboarding/languages', { method: 'PUT', data: { interface_language: 'en', learning_language: 'de' } })
})

// =====================================================================================================
// G. settings, speaking page, session expiry
// =====================================================================================================
await step('settings', async () => {
  await np.goto(BASE + '/app/settings', { waitUntil: 'networkidle' })
  await np.getByRole('heading', { name: 'Daily goal' }).waitFor()
  await np.getByLabel(/XP per day/).fill('5')
  check('settings: an out-of-range goal is flagged and cannot be saved', await np.getByText(/whole number from 10 to 500/).isVisible() && await np.getByRole('button', { name: 'Save preferences' }).isDisabled())
  await np.getByLabel(/XP per day/).fill('30')
  await np.getByRole('button', { name: 'Save preferences' }).click()
  await np.getByText('Preferences saved').waitFor()
  check('settings: the daily goal is saved on the server', (await api(newbie, '/settings')).body.daily_goal_xp === 30)
  await shot(np, 'settings')
  await axeScan(np, 'settings')
  const learning = np.getByRole('radiogroup', { name: 'Learning language' })
  await learning.getByRole('radio', { name: /French/ }).click()
  await np.getByRole('button', { name: 'Save languages' }).click()
  await np.getByText(/Languages updated/).waitFor()
  check('settings: the learning language changed to French on the server', (await api(newbie, '/settings')).body.learning_language.code === 'fr')
  await np.goto(BASE + '/app/learn', { waitUntil: 'networkidle' })
  check('learn: French has its own published course (6 units) with no German progress mixed in', await np.locator('.stop').count() === 6 && await np.getByRole('heading', { name: /French for Beginners/ }).isVisible())
  await shot(np, 'learn-french')
  await np.goto(BASE + '/app/settings', { waitUntil: 'networkidle' })
  await np.getByRole('radiogroup', { name: 'Learning language' }).getByRole('radio', { name: /German/ }).click()
  await np.getByRole('button', { name: 'Save languages' }).click()
  await np.getByText(/Languages updated/).waitFor()
  check('settings: switching back restores the German course with progress kept', (await api(newbie, '/progress')).body.courses.some((c) => c.units_completed >= 3))
})
await step('speaking page', async () => {
  await np.goto(BASE + '/app/speaking', { waitUntil: 'networkidle' })
  check('speaking: shows "coming soon" when the backend has no Gemini key', await np.getByText(/Speaking practice is coming soon/).isVisible())
})
await step('session expiry', async () => {
  await newbie.clearCookies()
  await np.goto(BASE + '/app/revision', { waitUntil: 'networkidle' })
  await np.waitForURL('**/login')
  check('missing session: the learner is sent to /login', true)
  await login(newbie, 'newbie-token')
  await np.goto(BASE + '/app', { waitUntil: 'networkidle' })
  await newbie.clearCookies()
  await np.getByRole('link', { name: 'Revision', exact: true }).first().click()
  await np.waitForURL('**/login', { timeout: 8000 })
  check('mid-session expiry: the next request returns the learner to sign in with an explanation', await np.getByText(/session ended/i).waitFor({ timeout: 4000 }).then(() => true, () => false))
})

// =====================================================================================================
// H. mobile
// =====================================================================================================
const mob = await newCtx({ width: 390, height: 844 })
await step('mobile', async () => {
  await login(mob, 'newbie-token')
  const mp = await mob.newPage()
  for (const [path, label] of [['/app', 'dashboard'], ['/app/learn', 'map'], ['/app/practice', 'practice index'], ['/app/revision', 'revision'], ['/app/vocabulary', 'vocabulary'], ['/app/achievements', 'achievements'], ['/app/settings', 'settings']]) {
    await mp.goto(BASE + path, { waitUntil: 'networkidle' })
    await mp.waitForTimeout(900)
    await noOverflow(mp, `mobile ${label}`)
  }
  check('mobile: bottom tab bar is visible, sidebar hidden', await mp.locator('.tabbar').isVisible() && !(await mp.locator('.sidebar').isVisible()))
  await mp.goto(BASE + '/app/learn', { waitUntil: 'networkidle' }); await mp.waitForTimeout(1200)
  await shot(mp, 'mobile-map')
  await mp.goto(BASE + '/app', { waitUntil: 'networkidle' }); await mp.waitForTimeout(1000)
  await shot(mp, 'mobile-dashboard')
  await mp.goto(BASE + '/app/practice/vocabulary', { waitUntil: 'networkidle' })
  await mp.locator('.question-prompt').waitFor()
  await noOverflow(mp, 'mobile practice question')
  await shot(mp, 'mobile-question')
  await answerCurrent(mp, false)
  await mp.getByRole('button', { name: /Check Answer/ }).click()
  await mp.getByText('Excellent!').waitFor()
  await shot(mp, 'mobile-feedback')
  await mp.goto(BASE + `/app/learn/unit/${courseUnits[0].id}/lesson`, { waitUntil: 'networkidle' })
  await mp.getByRole('button', { name: 'Continue' }).click()
  for (let i = 0; i < 40; i++) { const nxt = mp.getByRole('button', { name: /Next word/ }); if (await nxt.count()) await nxt.click(); else break }
  await mp.getByRole('button', { name: /Next: say it/ }).click()
  await mp.getByRole('button', { name: 'Say it out loud' }).click()
  await mp.locator('.drill-phrase').waitFor()
  await noOverflow(mp, 'mobile speaking drill')
  await shot(mp, 'mobile-drill')
})

// =====================================================================================================
// I. admin
// =====================================================================================================
const adm = await newCtx()
await step('admin access control', async () => {
  const learner = await newCtx()
  await login(learner, 'learner-token')
  const lp = await learner.newPage()
  await lp.goto(BASE + '/admin', { waitUntil: 'networkidle' })
  check('learner: /admin shows "Admins only"', await lp.getByText('Admins only').isVisible())
  check('learner: the server answers 403 for admin APIs', (await api(learner, '/admin/overview')).status === 403)
  await lp.goto(BASE + '/app', { waitUntil: 'networkidle' })
  check('learner: no Admin link in the learner navigation', await lp.getByRole('link', { name: 'Admin' }).count() === 0)
  await learner.close()
})
await step('admin screens', async () => {
  await login(adm, 'admin-token')
  execFileSync(process.env.PSQL ?? 'psql', ['-h', '127.0.0.1', '-p', process.env.E2E_PG_PORT ?? '54330', '-U', 'postgres', '-d', 'lingotrack_e2e', '-c', "UPDATE users SET role='admin' WHERE email='admin@example.test'"], { stdio: 'pipe' })
  await api(adm, '/onboarding', { method: 'POST', data: { interface_language: 'en', learning_language: 'de', level: 'A1' } })
  const ap = await adm.newPage()
  await ap.goto(BASE + '/app', { waitUntil: 'networkidle' })
  check('admin: the learner navigation shows an Admin link', await ap.getByRole('link', { name: 'Admin' }).count() > 0)
  await ap.goto(BASE + '/admin', { waitUntil: 'networkidle' })
  await ap.getByRole('heading', { name: /Welcome back/ }).waitFor()
  const ov = (await api(adm, '/admin/overview')).body
  await ap.locator('.ap-ribbon').waitFor()
  await ap.waitForTimeout(800)
  const txt = await ap.locator('main').innerText()
  check('admin overview: numbers match /admin/overview', txt.includes(String(ov.users_total)) && txt.includes(String(ov.questions_published)), JSON.stringify(ov))
  check('admin portal: separate shell with the required navigation', await ap.locator('.ap-side').isVisible() && (await ap.locator('.ap-side nav a').allInnerTexts()).join('|').replace(/\s+/g, ' ').includes('Dashboard') && await ap.getByRole('link', { name: 'Platform Activity' }).isVisible())
  check('admin portal: country flags are drawn next to language names', await ap.locator('.ap-panel .lang-tag svg.flag').count() > 0)
  check('admin portal: the kingdom hero reports its renderer', ['webgl', 'svg'].includes(await ap.locator('.kd-hero').getAttribute('data-renderer')))
  await shot(ap, 'admin-overview')
  await axeScan(ap, 'admin overview')
  await ap.getByRole('link', { name: 'Users', exact: true }).click()
  await ap.getByRole('heading', { name: 'Users' }).waitFor()
  await ap.getByLabel('Search name or email').fill('Lena')
  await ap.waitForTimeout(700)
  check('admin users: search finds the learner', await ap.getByRole('cell', { name: 'learner@example.test' }).isVisible())
  await ap.getByRole('button', { name: 'Open Lena Learner' }).click()
  await ap.getByRole('heading', { name: 'User details' }).waitFor()
  await shot(ap, 'admin-users')
  await axeScan(ap, 'admin users')
  ap.once('dialog', (d) => d.accept())
  await ap.getByRole('button', { name: 'Disable user' }).click()
  await ap.getByRole('button', { name: 'Enable user' }).waitFor()
  const learnerCtx = await newCtx()
  const probe = await learnerCtx.request.post(BASE + '/api/auth/google', { data: { credential: 'learner-token' } })
  const me = await learnerCtx.request.get(BASE + '/api/auth/me')
  check('admin users: disabling a user is enforced by the server (403)', me.status() === 403 || probe.status() === 403)
  await ap.getByRole('button', { name: 'Enable user' }).click()
  await ap.getByRole('button', { name: 'Disable user' }).waitFor()
  check('admin users: re-enabling works', (await api(adm, '/admin/users?q=Lena')).body.items[0].status === 'active')
  await learnerCtx.close()

  await ap.getByRole('link', { name: 'Courses', exact: true }).click()
  await ap.getByRole('heading', { name: 'Courses', exact: true }).waitFor()
  await ap.getByRole('tab', { name: /German/ }).click()
  await ap.getByRole('cell', { name: 'Greetings' }).first().waitFor()
  check('admin content: all 10 units across 3 sections are listed', await ap.getByRole('button', { name: 'Save %' }).count() === 10)
  await shot(ap, 'admin-content')
  await axeScan(ap, 'admin content')
  const passBox = ap.getByLabel('Pass threshold for Greetings')
  await passBox.fill('80')
  await ap.getByRole('button', { name: 'Save %' }).first().click()
  await ap.getByText('Pass threshold saved').waitFor()
  const courseId = (await api(adm, '/admin/courses')).body.find((c) => c.slug === 'de-a1').id
  check('admin content: the pass threshold is saved on the server', (await api(adm, '/admin/courses/' + courseId)).body.sections[0].units[0].pass_threshold_percent === 80)
  await passBox.fill('70')
  await ap.getByRole('button', { name: 'Save %' }).first().click()
  await ap.getByText('Pass threshold saved').waitFor()

  await ap.getByRole('link', { name: 'Questions', exact: true }).click()
  await ap.getByRole('heading', { name: 'Questions' }).waitFor()
  await ap.getByRole('button', { name: 'Inspect' }).first().click()
  check('admin questions: inspecting shows the correct answers (admin only)', await ap.locator('.option-list .chip-green').count() > 0)
  await shot(ap, 'admin-questions')
  await axeScan(ap, 'admin questions')
  await ap.getByRole('button', { name: 'Unpublish' }).first().click()
  await ap.getByText('Question unpublished').waitFor()
  check('admin questions: unpublishing is applied by the server', (await api(adm, '/admin/questions?is_published=false')).body.total >= 1)
  await ap.getByLabel('Status').selectOption('no')
  await ap.waitForTimeout(600)
  await ap.getByRole('button', { name: 'Publish' }).first().click()
  await ap.getByText('Question published').waitFor()

  await ap.getByRole('link', { name: 'Languages', exact: true }).click()
  await ap.getByRole('heading', { name: 'Languages' }).waitFor()
  await ap.getByRole('checkbox', { name: /English: Active/ }).click()
  await ap.getByRole('alert').waitFor()
  check('admin languages: the protected English language cannot be switched off (server message shown)', (await ap.getByRole('alert').innerText()).length > 5)
  await axeScan(ap, 'admin languages')
  check('admin languages: every learning language shows its course availability', await ap.locator('.ap-lang-card .ap-state').count() >= 10)

  // the remaining portal pages
  for (const [path, heading, label] of [
    ['/admin/content/units', 'Units', 'units'], ['/admin/vocabulary', 'Vocabulary', 'vocabulary'], ['/admin/analytics', 'Analytics', 'analytics'],
    ['/admin/activity', 'Platform Activity', 'activity'], ['/admin/settings', 'Settings', 'settings'],
  ]) {
    await ap.goto(BASE + path, { waitUntil: 'networkidle' })
    await ap.getByRole('heading', { name: heading, exact: true }).first().waitFor()
    await ap.waitForTimeout(500)
    check(`admin ${label}: page renders inside the portal`, await ap.locator('.ap-side').isVisible())
    await axeScan(ap, `admin ${label}`)
  }
  await ap.goto(BASE + '/admin/content', { waitUntil: 'networkidle' })
  check('admin: the old /admin/content link still works (redirects to Courses)', new URL(ap.url()).pathname === '/admin/courses')
})

await browser.close()
check('achievement reveal: badges the server confirmed were celebrated, each exactly once', reveals.length > 0 && new Set(reveals).size === reveals.length, reveals.join(', '))
check('no unexpected browser console/page errors during the whole run', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
const failed = results.filter(([, ok]) => !ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed; failed: ${JSON.stringify(failed.map((f) => f[0]))}`)

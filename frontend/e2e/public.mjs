// Public-page browser check (landing, sample lesson, login, route protection) against `npm run dev` (port 5173).
// Needs: Microsoft Edge or Chrome installed (channel 'msedge'; set E2E_CHANNEL=chrome to change). See e2e/README.md.
import { chromium } from 'playwright-core'
import { readFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const shots = join(here, 'out', 'public')
mkdirSync(shots, { recursive: true })
const axeSource = readFileSync(join(here, '..', 'node_modules/axe-core/axe.min.js'), 'utf8')
const BASE = process.env.E2E_BASE ?? 'http://localhost:5173'
const results = []
const check = (name, ok, note = '') => { results.push([name, !!ok]); console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (note ? `  [${note}]` : '')) }

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'msedge', headless: true })

async function axeScan(page, label) {
  await page.evaluate(axeSource)
  const r = await page.evaluate(async () => await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }))
  const bad = r.violations.map((v) => `${v.id}(${v.impact}) x${v.nodes.length}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)
  check(`axe ${label}: no WCAG A/AA violations`, bad.length === 0, bad.join(' ;; '))
}

for (const [w, h, label] of [[375, 812, 'mobile'], [768, 1024, 'tablet'], [1280, 800, 'desktop']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } })
  const page = await ctx.newPage()
  const errors = []
  page.on('console', (m) => { if (m.type() === 'error' && !/401/.test(m.text())) errors.push(m.text()) }) // the 401 is the expected signed-out /auth/me probe
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(BASE + '/', { waitUntil: 'networkidle' })
  await page.waitForSelector('text=One world. Many languages. Endless adventures.')
  check(`landing ${label}: headline + Start Your Adventure`, await page.getByRole('link', { name: 'Start Your Adventure' }).first().isVisible())
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check(`landing ${label}: no horizontal scroll`, overflow <= 0, `overflow=${overflow}`)
  await page.screenshot({ path: join(shots, `landing-${label}-top.png`) })
  await page.getByRole('group', { name: 'Word bank' }).waitFor({ timeout: 10000 })
  await page.screenshot({ path: join(shots, `landing-${label}-full.png`), fullPage: true })
  if (label === 'desktop') await axeScan(page, 'landing')
  check(`landing ${label}: no console errors`, errors.length === 0, errors.slice(0, 3).join(' | '))
  await ctx.close()
}

// ---- interactions on desktop
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await ctx.newPage()
  const apiWrites = []
  page.on('request', (r) => { if (r.url().includes('/api/') && r.method() !== 'GET') apiWrites.push(r.method() + ' ' + r.url()) })
  await page.goto(BASE + '/', { waitUntil: 'networkidle' })

  // language preview (real /languages)
  const chips = page.getByRole('radio').filter({ hasText: /./ })
  await page.locator('#languages').scrollIntoViewIfNeeded()
  const german = page.getByRole('radio', { name: /German/ })
  check('language preview: real languages loaded from the API', await german.count() > 0)
  if (await german.count()) { await german.click(); await page.waitForFunction(() => document.querySelector('.lang-hello')?.textContent === 'Hallo', null, { timeout: 3000 }).catch(() => {}); check('language preview: picking German shows Hallo', await page.locator('.lang-hello').innerText() === 'Hallo') }

  // sample lesson: REAL mouse drag of the first tile into the answer line
  await page.locator('#sample-lesson').scrollIntoViewIfNeeded()
  const tileIch = page.getByRole('button', { name: /^Ich\. Add to your answer/ })
  const line = page.getByRole('group', { name: 'Your German sentence' })
  const a = await tileIch.boundingBox(); const b = await line.boundingBox()
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 15, a.y + a.height / 2 - 10, { steps: 4 })
  await page.mouse.move(b.x + 40, b.y + b.height / 2, { steps: 12 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  check('sample lesson: dragging a tile into the line works', await line.getByRole('button', { name: /Word 1: Ich/ }).count() === 1)
  for (const w of ['möchte', 'einen', 'Kaffee', 'bitte']) await page.getByRole('button', { name: new RegExp('^' + w + '\\. Add to your answer') }).click()
  await page.screenshot({ path: join(shots, 'sample-built.png') })
  await page.getByRole('button', { name: 'Check Answer' }).click()
  await page.waitForSelector('text=Excellent!')
  check('sample lesson: correct sentence -> Excellent + sample XP', (await page.getByRole('progressbar', { name: 'Sample XP' }).getAttribute('aria-valuenow')) === '10')
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(shots, 'sample-correct.png') })
  check('sample lesson: no non-GET API request was made', apiWrites.length === 0, apiWrites.join(','))

  // drag back to bank + wrong order feedback
  await page.getByRole('button', { name: 'Play again' }).click()
  for (const w of ['möchte', 'Ich', 'einen', 'Kaffee', 'bitte']) await page.getByRole('button', { name: new RegExp('^' + w + '\\. Add to your answer') }).click()
  await page.getByRole('button', { name: 'Check Answer' }).click()
  check('sample lesson: wrong order -> gentle "Almost!"', await page.getByText('Almost!').first().isVisible())

  // adventure map
  await page.locator('#map').scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: /^Numbers/ }).click()
  check('adventure map: selecting a stop updates the caption', (await page.locator('.map-caption h3').innerText()) === 'Numbers')
  await page.screenshot({ path: join(shots, 'map.png') })

  // Hindi: the visitor can switch the interface language and the page really changes
  await page.goto(BASE + '/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'हिन्दी' }).click()
  await page.waitForSelector('text=एक दुनिया। अनेक भाषाएँ। अनगिनत सफ़र।')
  check('hindi: landing headline, nav and CTA are Hindi', await page.getByRole('link', { name: 'अपना सफ़र शुरू करें' }).first().isVisible() && (await page.evaluate(() => document.documentElement.lang)) === 'hi')
  await page.screenshot({ path: join(shots, 'landing-hindi.png') })
  await page.getByRole('button', { name: 'EN', exact: true }).click()

  // keyboard: tab order reaches the main CTA
  await page.goto(BASE + '/', { waitUntil: 'networkidle' })
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab')
  const focused = await page.evaluate(() => document.activeElement?.textContent || document.activeElement?.getAttribute('aria-label'))
  check('keyboard: Tab moves through interactive elements', !!focused, focused)

  // login page
  await page.getByRole('link', { name: 'Start Your Adventure' }).first().click()
  await page.waitForURL('**/login')
  await page.waitForTimeout(2500)
  await page.screenshot({ path: join(shots, 'login.png') })
  check('login: Google button rendered (iframe from accounts.google.com)', await page.locator('iframe[src*="accounts.google.com"]').count() > 0 || await page.locator('.google-signin-btn iframe, .google-signin-btn div[role=button]').count() > 0)
  await axeScan(page, 'login')

  // protected routes bounce to login when signed out
  await page.goto(BASE + '/app/learn', { waitUntil: 'networkidle' })
  check('signed out: /app/learn redirects to /login', page.url().endsWith('/login'))
  await page.goto(BASE + '/admin', { waitUntil: 'networkidle' })
  check('signed out: /admin redirects to /login', page.url().endsWith('/login'))
  await ctx.close()
}

// ---- reduced motion + mobile menu
{
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  await page.goto(BASE + '/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Open menu' }).click()
  check('mobile: hamburger opens the menu with links', await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Log in' }).isVisible())
  await page.screenshot({ path: join(shots, 'mobile-menu.png') })
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Try a lesson' }).click()
  await page.locator('#sample-lesson').waitFor()
  for (const w of ['Ich', 'möchte', 'einen', 'Kaffee', 'bitte']) await page.getByRole('button', { name: new RegExp('^' + w + '\\. Add to your answer') }).click()
  await page.getByRole('button', { name: 'Check Answer' }).click()
  await page.waitForSelector('text=Excellent!')
  check('reduced motion: celebration is a static sparkle (no particles)', await page.locator('.confetti-static').count() > 0 && await page.locator('.confetti i').count() === 0)
  await page.screenshot({ path: join(shots, 'mobile-correct-reduced.png') })
  await ctx.close()
}

await browser.close()
const failed = results.filter(([, ok]) => !ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed; failed: ${JSON.stringify(failed.map((f) => f[0]))}`)

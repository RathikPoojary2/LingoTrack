// Visual capture of signed-in screens against the LOCAL scratch backend (never Neon). node e2e/shot-app.mjs [token]
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, 'out', 'app')
mkdirSync(out, { recursive: true })
const BASE = process.env.E2E_BASE ?? 'http://localhost:5174'
const token = process.argv[2] ?? 'learner-token'
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'msedge', headless: true })
for (const [w, h, label] of [[1366, 850, 'd'], [390, 844, 'm']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } })
  const r = await ctx.request.post(BASE + '/api/auth/google', { data: { credential: token } })
  console.log('login', r.status())
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('PAGEERROR', String(e)))
  await page.goto(BASE + '/app', { waitUntil: 'networkidle' })
  console.log(label, 'at', page.url())
  const unit = await ctx.request.get(BASE + '/api/courses')
  const course = (await unit.json())[0]
  const tree = await (await ctx.request.get(BASE + '/api/courses/' + course.id)).json()
  const first = tree.sections[0].units[0].id
  const routes = ['/app', '/app/learn', '/app/learn/unit/' + first, '/app/practice', '/app/revision', '/app/vocabulary', '/app/achievements', '/app/settings', '/app/speaking']
  for (const p of routes) {
    await page.goto(BASE + p, { waitUntil: 'networkidle' })
    await page.waitForTimeout(700)
    const name = `${label}${p.replace(/[^a-z]+/gi, '-').slice(0, 40)}.png`
    await page.screenshot({ path: join(out, name), fullPage: process.env.FULL === '1' })
    console.log('saved', name)
  }
  if (process.env.LESSON) {
    await page.goto(BASE + '/app/learn/unit/' + first, { waitUntil: 'networkidle' })
    await page.getByRole('link', { name: /start|continue|begin|play/i }).first().click().catch(() => {})
    await page.waitForTimeout(900)
    await page.screenshot({ path: join(out, `${label}-lesson1.png`) })
  }
  await ctx.close()
}
await browser.close()

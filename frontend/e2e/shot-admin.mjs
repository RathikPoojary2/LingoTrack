// Screenshots of the Admin Portal against the LOCAL scratch backend (never Neon).
import { chromium } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
const BASE = process.env.E2E_BASE ?? 'http://localhost:5174'
mkdirSync('e2e/out/admin', { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const first = await browser.newContext()
await first.request.post(BASE + '/api/auth/google', { data: { credential: 'admin-token' } })
execFileSync(process.env.PSQL ?? 'psql', ['-h', '127.0.0.1', '-p', '54330', '-U', 'postgres', '-d', 'lingotrack_e2e', '-c', "UPDATE users SET role='admin' WHERE email='admin@example.test'"], { stdio: 'pipe' })
await first.close()
const pages = process.argv.slice(2).length ? process.argv.slice(2) : ['/admin', '/admin/languages', '/admin/courses', '/admin/questions', '/admin/vocabulary', '/admin/users', '/admin/analytics', '/admin/activity', '/admin/settings', '/admin/content/units']
for (const [w, h, tag] of [[1366, 850, 'd'], [390, 844, 'm']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } })
  await ctx.request.post(BASE + '/api/auth/google', { data: { credential: 'admin-token' } })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 160)))
  for (const p of pages) {
    await page.goto(BASE + p, { waitUntil: 'networkidle' })
    await page.waitForTimeout(p === '/admin' ? 3500 : 900)
    await page.screenshot({ path: `e2e/out/admin/${tag}${p.replace(/\W+/g, '-')}.png`, fullPage: w > 800 && p === '/admin' })
    console.log(tag, p, 'ok', errs.length ? errs.join('|') : '')
  }
  await ctx.close()
}
await browser.close()

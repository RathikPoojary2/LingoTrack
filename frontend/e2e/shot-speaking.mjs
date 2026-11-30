// Screenshot of the Speaking Adventure page (local scratch backend with the Gemini feature enabled; no session is started).
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const BASE = process.env.E2E_BASE ?? 'http://localhost:5175'
mkdirSync('e2e/out/shots', { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
for (const [w, h, name] of [[1366, 850, 'speaking-desktop'], [390, 844, 'speaking-mobile']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } })
  await ctx.request.post(BASE + '/api/auth/google', { data: { credential: 'newbie-token' } })
  const page = await ctx.newPage()
  const logs = []
  page.on('pageerror', (e) => logs.push('PAGEERROR ' + String(e).slice(0, 200)))
  await page.goto(BASE + '/app/speaking', { waitUntil: 'networkidle' })
  await page.locator('.sp-world').waitFor()
  await page.waitForTimeout(3500)
  console.log(name, await page.locator('.sp-world').getAttribute('data-renderer'), 'canvas', await page.locator('.sp-canvas canvas').count(), logs.join(' | '))
  await page.screenshot({ path: `e2e/out/shots/${name}.png`, fullPage: w < 800 })
  await ctx.close()
}
await browser.close()

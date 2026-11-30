import { chromium } from 'playwright-core'
const BASE = 'http://localhost:5174'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await ctx.request.post(BASE + '/api/auth/google', { data: { credential: 'newbie-token' } })
const page = await ctx.newPage()
await page.goto(BASE + '/app', { waitUntil: 'networkidle' })
await ctx.clearCookies()
await page.getByRole('link', { name: 'Revision', exact: true }).first().click()
await page.waitForURL('**/login', { timeout: 8000 })
await page.waitForTimeout(800)
console.log('visible', await page.getByText(/session ended/i).isVisible(), page.url())
await page.screenshot({ path: 'e2e/out/shots/expiry.png' })
await browser.close()

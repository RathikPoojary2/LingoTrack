// Screenshot of the 3D world on the dashboard (local scratch backend). node e2e/shot-world.mjs [token] [width] [height]
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const BASE = process.env.E2E_BASE ?? 'http://localhost:5174'
const [token = 'newbie-token', w = '1366', h = '900'] = process.argv.slice(2)
mkdirSync('e2e/out/shots', { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({ viewport: { width: Number(w), height: Number(h) } })
await ctx.request.post(BASE + '/api/auth/google', { data: { credential: token } })
const page = await ctx.newPage()
const logs = []
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(m.text().slice(0, 200)) })
page.on('pageerror', (e) => logs.push('PAGEERROR ' + String(e).slice(0, 300)))
await page.goto(BASE + '/app', { waitUntil: 'networkidle' })
const canvas = page.locator('.world-canvas')
await canvas.waitFor()
await page.waitForTimeout(3500)
console.log('renderer', await canvas.getAttribute('data-renderer'), 'canvases', await page.locator('.world-canvas canvas').count())
await canvas.screenshot({ path: `e2e/out/shots/world3d-${w}.png` })
console.log(logs.slice(0, 8).join('\n'))
await browser.close()

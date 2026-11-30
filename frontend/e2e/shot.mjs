// Quick visual capture of public pages (no assertions): node e2e/shot.mjs [url-path ...]. Output: e2e/out/shots/*.png
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, 'out', 'shots')
mkdirSync(out, { recursive: true })
const BASE = process.env.E2E_BASE ?? 'http://localhost:5173'
const paths = process.argv.slice(2).length ? process.argv.slice(2) : ['/']
const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'msedge', headless: true })
for (const [w, h, label] of [[1366, 800, 'desktop'], [390, 844, 'mobile']]) {
  const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage()
  for (const p of paths) {
    await page.goto(BASE + p, { waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    const name = `${label}${p.replace(/[^a-z0-9]+/gi, '-')}.png`
    await page.screenshot({ path: join(out, name), fullPage: process.env.FULL === '1' })
    console.log('saved', name)
  }
}
await browser.close()

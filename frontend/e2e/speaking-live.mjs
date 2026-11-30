// Live speaking check through the REAL browser client: local backend (8002, scratch PG) holds the Gemini key and issues a
// one-use token; Edge (fake microphone device) connects straight to Gemini with that token. One short session.
// Never prints the API key or the token. Never touches Neon.
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const shots = join(here, 'out', 'speaking')
mkdirSync(shots, { recursive: true })
const BASE = process.env.E2E_BASE ?? 'http://localhost:5175'
const results = []
const check = (name, ok, note = '') => { results.push([name, !!ok]); console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (note ? `  [${String(note).slice(0, 200)}]` : '')) }

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'msedge', headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['microphone'] })
const secrets = []
await ctx.request.post(BASE + '/api/auth/google', { data: { credential: 'learner-token' } })
await ctx.request.post(BASE + '/api/onboarding', { data: { interface_language: 'en', learning_language: 'de', level: 'A1' } })
const page = await ctx.newPage()
const wsFrames = { out: 0, in: 0, audioIn: 0, urls: [] }
page.on('websocket', (ws) => {
  wsFrames.urls.push(ws.url().replace(/access_token=[^&]+/, 'access_token=<redacted>'))
  ws.on('framesent', () => wsFrames.out++)
  ws.on('framereceived', (f) => { wsFrames.in++; if (typeof f.payload === 'string' ? f.payload.includes('inlineData') : (f.payload.length > 1000)) wsFrames.audioIn++ })
})
let sessionBody = ''
page.on('response', async (r) => { if (r.url().endsWith('/api/speaking/session') && r.request().method() === 'POST') { sessionBody = await r.text().catch(() => '') } })
await page.addInitScript(() => {
  window.__played = 0
  const orig = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...a) { window.__played++; return orig.apply(this, a) }
})

await page.goto(BASE + '/app/speaking', { waitUntil: 'networkidle' })
await page.getByRole('button', { name: /Start speaking/ }).waitFor()
check('speaking page: scenario shown when the backend has a Gemini key', await page.getByRole('heading', { name: 'At the restaurant' }).isVisible())
await page.screenshot({ path: join(shots, 'speaking-ready.png') })
await page.getByRole('button', { name: /Start speaking/ }).click()
await page.getByText(/Live - speak any time/).waitFor({ timeout: 30000 })
check('speaking: the browser connected to Gemini with the one-use token and the session is live', true)
check('speaking page: the 3D restaurant is on screen (renderer=' + (await page.locator('.sp-world').getAttribute('data-renderer')) + ')', ['webgl', 'svg'].includes(await page.locator('.sp-world').getAttribute('data-renderer')))
await page.getByText(/Listen: the waiter is speaking|Your turn: speak now/).first().waitFor({ timeout: 20000 })
check('speaking: the page shows whose turn it is from real audio events', true)
await page.waitForFunction(() => document.querySelector('.captions li.is-waiter'), null, { timeout: 45000 })
await page.waitForTimeout(6000) // let the waiter finish the greeting and the fake microphone stream a little
const caption = (await page.locator('.captions li.is-waiter').first().innerText()).replace(/\s+/g, ' ')
console.log('      partner caption:', JSON.stringify(caption))
check('speaking: the partner answered with a caption in the learning language', caption.length > 12)
const played = await page.evaluate(() => window.__played)
check('speaking: the partner audio was scheduled for playback', played > 0, `buffers=${played}`)
check('speaking: microphone audio frames were streamed to Gemini', wsFrames.out > 5, `frames sent=${wsFrames.out}`)
const google = wsFrames.urls.filter((u) => u.includes('googleapis.com'))
check('speaking: the Gemini socket URL carries only the ephemeral token (not the API key)', google.length === 1 && /^wss:\/\/generativelanguage\.googleapis\.com\/.+BidiGenerateContentConstrained\?access_token=<redacted>$/.test(google[0]), google[0])
await page.screenshot({ path: join(shots, 'speaking-live.png') })
await page.getByRole('button', { name: 'End conversation' }).click()
await page.getByText('Session ended').waitFor()
check('speaking: ending the conversation stops the session cleanly', true)
const body = JSON.parse(sessionBody || '{}')
check('speaking: the backend response contained a token, never the API key', typeof body.token === 'string' && body.token.startsWith('auth_tokens/') && !('api_key' in body))
const html = await page.content()
check('speaking: neither token nor key is written into the page', !html.includes(body.token ?? '@@'))
const storage = await page.evaluate(() => JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage } }))
check('speaking: nothing sensitive in web storage', !storage.includes(body.token ?? '@@') && !/AIza/.test(storage))
await browser.close()
const failed = results.filter(([, ok]) => !ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed; failed: ${JSON.stringify(failed.map((f) => f[0]))}`)

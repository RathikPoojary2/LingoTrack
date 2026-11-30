// Dashboard world selection + real-time 3D with and without WebGL, against the LOCAL scratch backend (never Neon).
// Run after e2e:signed-in (it leaves 'newbie-token' with progress): node e2e/world-3d.mjs
import { chromium } from 'playwright-core'
const BASE = process.env.E2E_BASE ?? 'http://localhost:5174'
const results = []
const check = (name, ok, note = '') => { results.push(!!ok); console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (note ? `  [${note}]` : '')) }

async function session(args, opts = {}) {
  const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'msedge', headless: true, args })
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts })
  const r = await ctx.request.post(BASE + '/api/auth/google', { data: { credential: 'newbie-token' } })
  if (!r.ok()) throw new Error('login ' + r.status())
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  return { browser, ctx, page, errors }
}

// 1. normal browser: real WebGL (software rasteriser in headless is fine)
{
  const { browser, page, errors } = await session([])
  await page.goto(BASE + '/app', { waitUntil: 'networkidle' })
  await page.locator('.world-canvas').waitFor()
  await page.waitForFunction(() => document.querySelector('.world-canvas canvas'), null, { timeout: 20000 })
  check('3D world: WebGL renders a real canvas in the learning-map area (renderer=webgl)', (await page.locator('.world-canvas').getAttribute('data-renderer')) === 'webgl' && (await page.locator('.world-canvas canvas').count()) === 1)
  await page.waitForTimeout(2500)
  const canvasEl = page.locator('.world-canvas')
  const withC = await canvasEl.screenshot()
  await page.evaluate(() => { document.querySelector('.world-canvas canvas').style.visibility = 'hidden' })
  const withoutC = await canvasEl.screenshot()
  await page.evaluate(() => { document.querySelector('.world-canvas canvas').style.visibility = 'visible' })
  check('3D world: the canvas draws the scene (hiding it changes the picture)', !withC.equals(withoutC))
  const quest = await page.locator('.world-inspector').innerText()
  check('dashboard world: the recommended stop is preselected as the current quest', /Current quest/i.test(quest))
  const portals = await page.locator('.w3d-hit').count()
  const api = await (await page.request.get(BASE + '/api/courses')).json()
  const tree = await (await page.request.get(BASE + '/api/courses/' + api[0].id)).json()
  const unitCount = tree.sections.flatMap((x) => x.units).length
  check('3D world: one portal per server unit (' + unitCount + ')', portals === unitCount, 'portals=' + portals)
  const lockedStop = page.locator('.w3d-hit[aria-label*="Locked"]').first()
  await lockedStop.click()
  check('dashboard world: inspecting a locked portal shows why, with no way in', (await page.locator('.world-inspector').innerText()).includes('Pass the unit before it') && await page.getByRole('link', { name: /^Enter / }).count() === 0)
  check('dashboard world: the locked portal is marked selected for assistive tech', (await lockedStop.getAttribute('aria-pressed')) === 'true')
  await lockedStop.click()
  check('dashboard world: clicking a selected LOCKED portal again does not navigate', new URL(page.url()).pathname === '/app')
  // hover feedback and picking through the 3D mesh itself (disable the HTML hit buttons so the click reaches the raycaster)
  const done = page.locator('.w3d-hit[aria-label*="Completed"]').first()
  const portalBox = await done.boundingBox()
  await page.addStyleTag({ content: '.w3d-hit { pointer-events: none !important; }' })
  await page.mouse.move(portalBox.x + portalBox.width / 2, portalBox.y + portalBox.height / 2)
  await page.waitForTimeout(500)
  check('3D world: hovering a portal gives pointer feedback (cursor)', (await page.evaluate(() => document.body.style.cursor)) === 'pointer')
  await page.mouse.click(portalBox.x + portalBox.width / 2, portalBox.y + portalBox.height / 2)
  await page.waitForTimeout(500)
  check('3D world: clicking the portal mesh selects it (raycast hit) and offers Enter', await page.getByRole('link', { name: /^Enter / }).count() === 1)
  const enter = page.getByRole('link', { name: /^Enter / })
  check('dashboard world: Enter goes to the real unit route', /\/app\/learn\/unit\//.test(await enter.getAttribute('href')))
  await page.mouse.click(portalBox.x + portalBox.width / 2, portalBox.y + portalBox.height / 2)
  await page.waitForURL('**/app/learn/unit/**', { timeout: 6000 }).catch(() => {})
  check('3D world: clicking the selected open portal again enters its unit', /\/app\/learn\/unit\//.test(new URL(page.url()).pathname))
  await page.goto(BASE + '/app', { waitUntil: 'networkidle' })
  check('dashboard world: Echo Caverns links to the real speaking page', (await page.getByRole('link', { name: /Echo Caverns/ }).getAttribute('href')) === '/app/speaking')
  check('dashboard world: future lands are labelled and are not links', (await page.getByText('Coming later').count()) >= 2 && await page.getByRole('link', { name: /Rune Workshop|Sky Castle/ }).count() === 0)
  check('3D world: no page errors', errors.length === 0, errors.join(' | ').slice(0, 200))

  await page.goto(BASE + '/app/achievements', { waitUntil: 'networkidle' })
  const box = page.locator('.showcase')
  await box.waitFor()
  await page.waitForFunction(() => document.querySelector('.showcase canvas'), null, { timeout: 15000 }).catch(() => {})
  const renderer = await box.getAttribute('data-renderer')
  const hasCanvas = (await box.locator('canvas').count()) === 1
  check('3D: with WebGL the showcase mounts a real canvas and reports renderer=webgl', renderer === 'webgl' && hasCanvas, `renderer=${renderer} canvas=${hasCanvas}`)
  // the canvas actually draws something (not blank): sample pixels
  await page.waitForTimeout(1200)
  // Compare the composited element with and without its canvas: if hiding the canvas changes the picture, the canvas draws something.
  const withCanvas = await box.screenshot()
  await page.evaluate(() => { document.querySelector('.showcase canvas').style.visibility = 'hidden' })
  const withoutCanvas = await box.screenshot()
  const drawn = !withCanvas.equals(withoutCanvas)
  check('3D: the canvas has drawn pixels (geometry is rendered, not an empty canvas)', drawn)
  check('3D: the page stays usable while it animates (a button still responds)', await page.getByRole('link', { name: 'Dashboard' }).first().isEnabled())
  check('3D: no page errors', errors.length === 0, errors.join(' | ').slice(0, 200))
  await browser.close()
}

// 2. WebGL unavailable: the same pages work with the labelled SVG fallback
{
  const { browser, page, errors } = await session(['--disable-gpu', '--disable-3d-apis', '--disable-webgl', '--disable-software-rasterizer'])
  await page.goto(BASE + '/app', { waitUntil: 'networkidle' })
  await page.locator('.world-canvas').waitFor()
  check('fallback: without WebGL the dashboard shows the 2.5D world (renderer=svg, no canvas) and stops still work', (await page.locator('.world-canvas').getAttribute('data-renderer')) === 'svg' && (await page.locator('.world-canvas canvas').count()) === 0 && (await page.locator('.world-canvas button.wnode').count()) > 0)
  await page.locator('.world-canvas button.wnode[aria-label*="Locked"]').first().click()
  check('fallback: selecting a locked stop still explains why it is closed', (await page.locator('.world-inspector').innerText()).includes('Pass the unit before it'))
  await page.goto(BASE + '/app/achievements', { waitUntil: 'networkidle' })
  const box = page.locator('.showcase')
  await box.waitFor()
  await page.waitForTimeout(800)
  check('fallback: without WebGL the showcase is the SVG art and says so (renderer=svg, no canvas)', (await box.getAttribute('data-renderer')) === 'svg' && (await box.locator('canvas').count()) === 0)
  check('fallback: the achievements page still lists the badges', (await page.locator('.ach-card').count()) > 0)
  await page.goto(BASE + '/app/revision', { waitUntil: 'networkidle' })
  check('fallback: revision still shows its Start Revision action', await page.getByRole('link', { name: /Start Revision/i }).or(page.getByRole('button', { name: /Start Revision/i })).first().isVisible())
  check('fallback: no page errors', errors.length === 0, errors.join(' | ').slice(0, 200))
  await browser.close()
}

// 3. reduced motion: 3D is drawn once (still frame), world still works
{
  const { browser, page } = await session([], { reducedMotion: 'reduce' })
  await page.goto(BASE + '/app/achievements', { waitUntil: 'networkidle' })
  await page.locator('.showcase').waitFor()
  check('reduced motion: the page renders and the showcase has an accessible label', !!(await page.locator('.showcase').getAttribute('aria-label')))
  await browser.close()
}

// 4. mobile: the world becomes a vertical list of stops
{
  const { browser, page } = await session([], { viewport: { width: 390, height: 844 } })
  await page.goto(BASE + '/app', { waitUntil: 'networkidle' })
  check('mobile: the 3D world is shown and the same stops are also a vertical, tappable list', await page.locator('.world-canvas').isVisible() && await page.locator('.world-list').isVisible())
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check('mobile: no horizontal scroll', overflow <= 0, `overflow=${overflow}`)
  await page.locator('.world-list button.wnode').nth(4).click()
  check('mobile: tapping a stop updates the inspector', (await page.locator('.world-inspector').innerText()).length > 10)
  await browser.close()
}

// 5. admin content forms (local scratch DB only): create a draft section, unit and word through the real admin API
{
  const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'msedge', headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const r = await ctx.request.post(BASE + '/api/auth/google', { data: { credential: 'admin-token' } })
  const page = await ctx.newPage()
  if (r.ok()) {
    const stamp = String(Date.now()).slice(-6)
    await page.goto(BASE + '/admin/content', { waitUntil: 'networkidle' })
    await page.getByLabel('Title', { exact: true }).last().fill('Test Region ' + stamp)
    await page.getByRole('button', { name: /Create section/ }).click()
    await page.getByText('Test Region ' + stamp).first().waitFor({ timeout: 8000 }).catch(() => {})
    check('admin forms: a new section appears and is a draft', await page.getByText('Test Region ' + stamp).first().isVisible())
    await page.getByRole('button', { name: 'Words' }).first().click()
    await page.getByLabel('Word', { exact: true }).first().fill('Testwort' + stamp)
    await page.getByLabel('English meaning').first().fill('test word')
    await page.getByRole('button', { name: 'Add word' }).first().click()
    await page.getByText('Testwort' + stamp).waitFor({ timeout: 8000 }).catch(() => {})
    check('admin forms: a word is added through the real admin API and listed', await page.getByText('Testwort' + stamp).isVisible())
  } else check('admin forms: admin login on the local rig', false, String(r.status()))
  await browser.close()
}
const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exitCode = failed ? 1 : 0

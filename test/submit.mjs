import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const origin = new URL(process.env.PROXY_ORIGIN).origin
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  const page = await browser.newPage()
  const outside = []
  let domainError = false
  page.on('pageerror', error => console.log('JS error', error.name,
    error.message.includes('solveSimpleChallenge') ? 'solveSimpleChallenge' : ''))
  page.on('requestfailed', req => {
    if (req.resourceType() !== 'script') return
    const u = new URL(req.url())
    console.log('Script failed', u.hostname, u.pathname.slice(0,60), req.failure()?.errorText)
  })
  const results = page.locator('a[href] h3:visible')
  const challenge = page.locator('#proxy-verification:visible')
  await page.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.isNavigationRequest() && req.frame() === page.mainFrame() && url.origin !== origin) {
      outside.push(url.hostname + url.pathname)
      return route.abort()
    }
    return route.continue()
  })
  page.on('response', r => {
    if (r.request().resourceType() !== 'document' &&
        !(r.request().resourceType() === 'script' && r.status() >= 400)) return
    const u = new URL(r.url())
    const dest = new URL(r.headers().location || '/', u)
    if (r.request().isNavigationRequest() && r.frame() === page.mainFrame() && u.origin !== origin)
      outside.push(u.hostname + u.pathname)
    console.log(r.headers()['x-matched-path'] || '-', r.status(), u.hostname, u.pathname, r.headers().location ? dest.hostname+dest.pathname : '')
  })
  await page.goto(origin,{waitUntil:'domcontentloaded'})
  const input = page.locator('[name=q]:visible').first()
  await input.fill('234',{timeout:10000})
  await input.press('Enter')
  await results.or(challenge).or(page.locator('body[onload*="solveSimpleChallenge"]')).first()
    .waitFor({timeout:12000}).catch(()=>{})
  if (new URL(page.url()).pathname.startsWith('/sorry/')) {
    await page.waitForLoadState('load',{timeout:5000}).catch(()=>{})
    const widget = page.frameLocator('iframe[src*="/recaptcha/"][src*="/anchor"]').first()
    const widgetText = await widget.locator('body').innerText({timeout:5000}).catch(()=> '')
    domainError = /invalid domain for site key|网站密钥的域名无效/i.test(widgetText)
    console.log('verification widget', {domainError})
    console.log('challenge callback', await page.evaluate(() => ({
      inlineDefinition: Array.from(document.scripts).some(s=>s.textContent.includes('solveSimpleChallenge')),
      sources: Array.from(document.scripts).filter(s=>s.src).map(s=>new URL(s.src).pathname.slice(0,60)),
      required: document.body?.getAttribute('onload')?.includes('solveSimpleChallenge') || false,
      defined: typeof window.solveSimpleChallenge === 'function'
    })))
  }
  console.log(new URL(page.url()).pathname, outside)
  assert.deepEqual(outside,[])
  assert.equal(new URL(page.url()).origin, origin)
  if (await challenge.count()) {
    assert.equal(await page.title(), 'Google 需要验证')
    assert.ok(!domainError, 'Google reCAPTCHA rejected the proxy domain (429)')
    assert.fail('Google verification required (429), no search results')
  }
  assert.ok(await results.count(), 'No visible results')
} finally { await browser.close() }

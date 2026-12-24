import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const origin = new URL(process.env.PROXY_ORIGIN).origin
const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  const page = await browser.newPage()
  const outside = []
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
    if (r.request().resourceType() !== 'document') return
    const u = new URL(r.url())
    const dest = new URL(r.headers().location || '/', u)
    console.log(r.status(), u.hostname, u.pathname, r.headers().location ? dest.hostname+dest.pathname : '')
  })
  await page.goto(origin,{waitUntil:'domcontentloaded'})
  const input = page.locator('[name=q]:visible').first()
  await input.fill('123',{timeout:10000})
  await input.press('Enter')
  await results.or(challenge).first().waitFor({timeout:15000}).catch(()=>{})
  console.log(new URL(page.url()).pathname, outside)
  assert.deepEqual(outside,[])
  assert.equal(new URL(page.url()).origin, origin)
  if (await challenge.count()) {
    assert.equal(await page.title(), 'Google 需要验证')
    assert.fail('Google verification required (429), no search results')
  }
  assert.ok(await results.count(), 'No visible results')
} finally { await browser.close() }

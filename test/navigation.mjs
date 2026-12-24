import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { proxy } from '../lib/proxy.mjs'

const live = process.env.PROXY_ORIGIN
const origin = new URL(live || 'https://fixture.vercel.app').origin
const search = '/search?q=vercel'
const cases = [
  ['/search?start=10', '/search?start=10'],
  ['https://www.google.com/search?q=a&amp;start=20', '/search?q=a&start=20'],
  ['//google.com/search?q=%E4%B8%AD', '/search?q=%E4%B8%AD'],
  [' HTTPS://WWW.GOOGLE.COM:443/search?q=a ', '/search?q=a'],
  ['https&#58;//www.google.com/search?q=b', '/search?q=b'],
  ['https://www.google.com/url?q=https%3A%2F%2Fexample.org', '/url?q=https%3A%2F%2Fexample.org', '/redirect', 'https://example.org/'],
  ['https://consent.google.com/ml', '/_google-consent/ml'],
  ['https://example.org/dynamic', '/url?q=dynamic'],
  ['https://example.org/result', 'https://example.org/result'],
  ['https://www.google.com.example.org/', 'https://www.google.com.example.org/'],
]
const fixture = cases.map(([href], i) =>
  `<a href="${href}" ${href.endsWith('/dynamic') ? 'data-rw="https://www.google.com/url?q=dynamic" onclick="this.href=this.dataset.rw"' : ''} ping="https://www.google.com/gen_204"><h3>Result ${i}</h3></a>`).join('')
function upstream(url) {
  const { pathname, search: query } = new URL(url)
  if (pathname + query === search) return new Response(fixture, {headers:{'content-type':'text/html'}})
  if (pathname === '/url' && query !== '?q=dynamic') return Response.redirect('https://www.google.com/redirect')
  if (pathname === '/redirect') return Response.redirect('https://example.org/')
  return new Response('destination')
}

const browser = await chromium.launch({executablePath:process.env.CHROMIUM || '/usr/bin/chromium'})
try {
  const context = await browser.newContext({serviceWorkers:'block'})
  const direct = new Set()
  const navigations = []
  const page = await context.newPage()
  // CDP intercepts each redirect hop, including the second and later requests.
  const session = await context.newCDPSession(page)
  await session.send('Fetch.enable')
  session.on('Fetch.requestPaused', async ({requestId, request, resourceType}) => {
    const url = new URL(request.url)
    const navigation = resourceType === 'Document'
    if (navigation) navigations.push(url.href)
    if ((navigation || resourceType === 'Ping') && /(^|\.)google\.(com|[a-z]{2}|com\.[a-z]{2}|co\.[a-z]{2})$/i.test(url.hostname)) direct.add(url.hostname)
    if (live && (url.origin === origin || ['Script','Stylesheet','Image','Font'].includes(resourceType))) return session.send('Fetch.continueRequest', {requestId})
    const result = url.origin === origin
      ? await proxy(new Request(request.url), upstream)
      : new Response('external')
    await session.send('Fetch.fulfillRequest', {
      requestId, responseCode:result.status,
      responseHeaders:Array.from(result.headers, ([name,value])=>({name,value})),
      body:Buffer.from(await result.arrayBuffer()).toString('base64')
    })
  })
  const links = page.locator('a[href]:has(h3)')
  let count
  for (let i=0; i < (count ?? 1); i++) {
    await page.goto(origin+search)
    await links.first().waitFor({timeout:8000}).catch(()=>{})
    count ??= await links.count()
    assert.ok(count, 'No search result links found. Consent or verification page is not a pass.')
    if (!live) assert.equal(count, cases.length)
    const link = links.nth(i)
    const href = await link.evaluate(a=>a.href)
    assert.match(href, /^https?:/)
    if (!live) assert.equal(await link.getAttribute('ping'), '/gen_204')
    navigations.length = 0
    // Keep new-tab results in the intercepted test tab.
    await link.evaluate(a=>a.target='_self')
    const navigation = page.waitForEvent('request', {predicate:r=>r.isNavigationRequest(), timeout:8000})
    await Promise.all([navigation, link.click({timeout:8000})])
    await page.waitForLoadState('load')
    assert.ok(navigations.length)
    if (!live) assert.deepEqual(navigations, cases[i].slice(1).map(path=>new URL(path,origin).href))
    console.log(i+1, navigations.map(url=>new URL(url).hostname).join(' → '))
  }
  assert.deepEqual([...direct], [], 'Direct Google requests detected')
  console.log(count, 'links checked, zero direct Google navigations or pings')
} finally {
  await browser.close()
}

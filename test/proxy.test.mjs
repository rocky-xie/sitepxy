import { test } from 'node:test'
import assert from 'node:assert/strict'
import { proxy, rewriteHtml } from '../lib/proxy.mjs'

const site = 'https://proxy.example'
const path = '/search?q=%E4%B8%AD+%2B&q=second&start=10'
test('search query, cookies, redirect and session', async () => {
  const request = new Request(site + path, {headers:{
    cookie:'NID=abc; _vercel_jwt=private', referer:site+'/', authorization:'secret'
  }})
  const result = await proxy(request, (url, opts) => {
    assert.equal(url, 'https://www.google.com' + path)
    assert.equal(opts.headers.get('cookie'), 'NID=abc')
    assert.equal(opts.headers.get('referer'), 'https://www.google.com/')
    assert.equal(opts.headers.has('authorization'), false)
    assert.equal(opts.redirect, 'manual')
    return new Response(null, {status:302, headers:[
      ['Location','https://www.google.com/search?start=20'],
      ['Set-Cookie','NID=new; Domain=.google.com; Secure; HttpOnly'],
      ['Set-Cookie','AEC=a; Path=/; domain=www.google.com']
    ]})
  })
  assert.equal(result.status,302)
  assert.equal(result.headers.get('location'),'/search?start=20')
  assert.deepEqual(result.headers.getSetCookie(),['NID=new; Secure; HttpOnly','AEC=a; Path=/'])
})
test('forms, pagination, refresh and external results', () => {
  const html = `<form action="https://www.google.com/search"><a href='//google.com/search?q=a&amp;start=10'><meta http-equiv=refresh content="0;url=https://www.google.com/retry">`
  assert.equal(rewriteHtml(html),html.replaceAll('https://www.google.com','').replace('//google.com','').replaceAll("'", '"'))
  const external = `<a href="https://www.google.com.example/"><script>let s='https://www.google.com/'</script>`
  assert.equal(rewriteHtml(external),external)
})
test('POST body and upstream error page', async () => {
  const r = await proxy(new Request(site+'/retry',{method:'POST',body:'a=1'}),async (_, opts)=>{
    assert.equal(await new Response(opts.body).text(),'a=1')
    return new Response('<a href="//www.google.com/search">',{status:429,headers:{
      'content-type':'text/html; charset=UTF-8','content-length':'999','content-encoding':'gzip'
    }})
  })
  assert.equal(r.status,429)
  assert.equal(r.headers.has('content-length'),false)
  assert.equal(r.headers.has('content-encoding'),false)
  assert.equal(await r.text(),'<a href="/search">')
})
test('binary and external redirects', async () => {
  const bytes = new Uint8Array([0,255,1])
  const r = await proxy(new Request(site),()=>new Response(bytes))
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()),bytes)
  const url = 'https://example.com/?q=https://www.google.com/'
  const redirect = await proxy(new Request(site),()=>Response.redirect(url))
  assert.equal(redirect.headers.get('location'),url)
})
test('consent stays on proxy and returns to search without changing continue', async () => {
  const next = '?continue=https%3A%2F%2Fwww.google.com%2Fsearch'
  const r = await proxy(new Request(site+path),()=>Response.redirect('https://consent.google.com/ml'+next))
  assert.equal(r.headers.get('location'),'/_google-consent/ml'+next)
  const page = await proxy(new Request(site+r.headers.get('location')), url=>{
    assert.equal(url,'https://consent.google.com/ml'+next)
    return new Response('<form action="/save">',{headers:{'content-type':'text/html'}})
  })
  assert.equal(await page.text(),'<form action="/_google-consent/save">')
  const back = await proxy(new Request(site+'/_google-consent/save'),()=>Response.redirect('https://www.google.com'+path))
  assert.equal(back.headers.get('location'),path)
})
test('search challenge stays local and preserves verification fields and 429', async () => {
  const target = 'https://www.google.com/sorry/index?continue=https%3A%2F%2Fwww.google.com%2Fsearch&q=opaque'
  const redirect = await proxy(new Request(site+path),()=>Response.redirect(target))
  const location = redirect.headers.get('location')
  assert.equal(location,target.slice('https://www.google.com'.length))
  const form = '<form action="/sorry/index"><input name="continue" value="https://www.google.com/search"></form>'
  const response = await proxy(new Request(site+location),url=>{
    assert.equal(url,target)
    return new Response('<html><head><title>https://www.google.com/search?q=123</title></head><body>'+form+'</body></html>',
      {status:429,headers:{'content-type':'text/html'}})
  })
  assert.equal(response.status,429)
  const html = await response.text()
  assert.match(html, /<title>Google 需要验证<\/title>/)
  assert.ok(html.includes(form))
  assert.ok(html.includes("Invalid domain for site key"))
  assert.ok(html.includes('id="proxy-verification"'))
})

import { SAXParser } from 'parse5-sax-parser'

const consentPath = '/_google-consent'
const consentHost = 'https://consent.google.com'
const consentUrl = /^(?:https?:)?\/\/consent\.google\.com(?::(?:80|443))?(?=[/?#]|$)/i
const google = /^(?:https?:)?\/\/(?:www\.)?google\.com(?::(?:80|443))?(?=[/?#]|$)/i

// Only anonymous search/session cookies belong on the upstream request.
const searchCookie = /^(?:NID|AEC|SOCS|CONSENT|PREF|DV|SNID|SG_SS|SGS|GOOGLE_ABUSE_EXEMPTION|__Secure-(?:ENID|BUCKET|STRP|YEC|SG_SS|BUID|PREF))=/

function localUrl(value, prefix) {
  value = value.trim().replace(/[\t\n\r]/g, '')
  if (consentUrl.test(value)) return consentPath + value.replace(consentUrl, '')
  if (prefix && /^\/(?!\/)/.test(value)) return prefix + value
  if (!google.test(value)) return value
  const path = value.replace(google, '')
  // Keep a double slash in a Google path from becoming an external hostname.
  return '/' + path.replace(/^\/+/, '')
}

function refresh(value, prefix) {
  return value.replace(/^(\s*[\d.]+\s*;\s*url\s*=\s*['"]?)([^'"]+)/i,
    (_, lead, url) => lead + localUrl(url, prefix))
}

// Edit only URL attributes. Preserve inline scripts, nonces and encoded query values.
export function rewriteHtml(html, prefix = '') {
  const parser = new SAXParser({ sourceCodeLocationInfo: true })
  let result = '', offset = 0
  parser.on('startTag', ({ tagName, attrs, sourceCodeLocation }) => {
    const isRefresh = tagName === 'meta' && attrs.some(a =>
      a.name === 'http-equiv' && a.value.toLowerCase() === 'refresh')
    for (const { name, value } of attrs) {
      const isContent = isRefresh && name === 'content'
      if (!isContent && !['href', 'action', 'formaction', 'src', 'poster', 'ping', 'data-rw', 'data-url'].includes(name)) continue
      const loc = sourceCodeLocation.attrs[name]
      if (!loc || loc.startOffset < offset) continue
      let target
      if (isContent) target = refresh(value, prefix)
      else if (name === 'ping') target = value.split(/\s+/).map(url => localUrl(url, prefix)).join(' ')
      else target = localUrl(value, prefix)
      if (target !== value) {
        const escaped = target.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
        result += html.slice(offset, loc.startOffset) + `${name}="${escaped}"`
        offset = loc.endOffset
      }
    }
  })
  parser.end(html)
  return result + html.slice(offset)
}

export async function proxy(request, send = fetch) {
  const { pathname, search, origin } = new URL(request.url)
  const consent = pathname === consentPath || pathname.startsWith(consentPath + '/')
  const prefix = consent ? consentPath : ''
  const upstream = consent ? consentHost : 'https://www.google.com'
  const headers = new Headers()
  for (const name of ['accept', 'accept-language', 'user-agent', 'content-type', 'range',
    'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform']) {
    if (request.headers.has(name)) headers.set(name, request.headers.get(name))
  }
  const cookies = (request.headers.get('cookie') || '').split(/;\s*/)
    .filter(c => searchCookie.test(c))
  if (cookies.length) headers.set('cookie', cookies.join('; '))
  for (const name of ['origin', 'referer']) {
    const value = request.headers.get(name)
    if (value === origin || value?.startsWith(origin + '/')) {
      headers.set(name, upstream + value.slice(origin.length).replace(/^\/_google-consent(?=\/)/, ''))
    }
  }
  headers.set('accept-encoding', 'identity')
  const signal = AbortSignal.timeout(20000)
  try {
    const response = await send(upstream + (pathname.slice(prefix.length) || '/') + search, {
      method: request.method, headers, redirect: 'manual', cache: 'no-store', signal,
      ...(request.body && { body: request.body, duplex: 'half' }),
    })
    const out = new Headers(response.headers)
    // fetch decodes compressed bodies. The old byte count and validators no longer apply.
    for (const name of ['content-length', 'content-encoding', 'transfer-encoding', 'connection',
      'keep-alive', 'alt-svc', 'etag', 'set-cookie', 'report-to', 'nel']) out.delete(name)
    out.set('cache-control', 'private, no-store')
    for (const cookie of response.headers.getSetCookie()) {
      if (!searchCookie.test(cookie)) continue
      out.append('set-cookie', cookie.replace(/;\s*domain=[^;]*/ig, ''))
    }
    if (out.has('location')) out.set('location', localUrl(out.get('location'), prefix))
    if (out.has('refresh')) out.set('refresh', refresh(out.get('refresh'), prefix))
    let body = response.body
    const type = out.get('content-type') || ''
    if (body && response.status !== 206 && /^text\/html\b/i.test(type) &&
        (!/charset=/i.test(type) || /charset=["']?utf-8\b/i.test(type))) {
      body = rewriteHtml(await response.text(), prefix)
      if (pathname.startsWith('/sorry/') && response.status === 429) {
        // Google uses the original search URL as the challenge page title.
        // Leave the challenge, form fields and opaque continue value intact.
        const title = '<title>Google 需要验证</title>'
        const notice = '<aside id="proxy-verification" lang="zh-CN"><strong>Google 暂未返回搜索结果（429）</strong><p>Google 检测到异常流量。如果验证码显示“Invalid domain for site key”，当前代理域名无法完成此验证。请稍后再试，或在可以直接访问 Google 的网络中使用 Google 搜索。</p><a href="/">返回搜索首页</a></aside>'
        body = body.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, title)
          .replace(/<body\b[^>]*>/i, tag => tag + notice)
      }
    }
    return new Response(body, { status: response.status, headers: out })
  } catch (error) {
    console.error('Google proxy', error.cause?.code || error.name)
    return new Response(signal.aborted ? 'Google request timed out' : 'Google proxy failed',
      { status: signal.aborted ? 504 : 502, headers: { 'cache-control': 'no-store' } })
  }
}

const MAX_BYTES = 2_000_000
const CHALLENGE = /cf-chl-|challenges\.cloudflare\.com|Just a moment\.\.\.|Browser verification|POWBlock/i

// Fetch public WEBTOON HTML without starting a browser. Redirects are manual
// and restricted to the configured origin; a challenge falls back to Chromium.
export async function fetchPublicHtml(profile, fetcher = fetch) {
  let url = profile.url
  for (let hop = 0; hop < 4; hop++) {
    let response
    try {
      response = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
      } })
    } catch { return null }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      await response.body?.cancel()
      if (!location) return null
      let next
      try { next = new URL(location, url) } catch { return null }
      if (next.origin !== profile.origin) return null
      url = next.href
      continue
    }
    if (response.status === 429) { await response.body?.cancel(); return { status: 429, body: { error: 'Upstream rate limit' } } }
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('text/html')) {
      await response.body?.cancel()
      return null
    }
    if (Number(response.headers.get('content-length')) > MAX_BYTES) { await response.body?.cancel(); throw new Error('Upstream response too large') }
    const reader = response.body?.getReader()
    if (!reader) return null
    const chunks = []; let size = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > MAX_BYTES) { await reader.cancel(); throw new Error('Upstream response too large') }
        chunks.push(value)
      }
    } catch (error) {
      if (String(error?.message).includes('response too large')) throw error
      return null
    } finally { reader.releaseLock() }
    const html = Buffer.concat(chunks).toString('utf8')
    if (!html.trim() || CHALLENGE.test(html)) return null
    return { status: 200, body: { content: html, upstreamStatus: response.status } }
  }
  return null
}

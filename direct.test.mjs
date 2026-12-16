import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchPublicHtml } from './direct.mjs'
const profile = { url: 'https://www.webtoons.com/en/search?keyword=test', origin: 'https://www.webtoons.com' }
test('public HTML is returned without browser, challenges fall back and 429 is preserved', async () => {
  const response = html => new Response(html, { headers: { 'content-type': 'text/html' } })
  assert.equal((await fetchPublicHtml(profile, async () => response('<html>ok</html>'))).body.content, '<html>ok</html>')
  assert.equal(await fetchPublicHtml(profile, async () => response('<title>Just a moment...</title>')), null)
  assert.equal((await fetchPublicHtml(profile, async () => new Response('', { status: 429 }))).status, 429)
})
test('redirects never leave the approved origin and response size is capped', async () => {
  let count = 0
  const external = await fetchPublicHtml(profile, async () => { count++; return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } }) })
  assert.equal(external, null)
  assert.equal(count, 1)
  const large = new Response('x'.repeat(2_000_001), { headers: { 'content-type': 'text/html' } })
  await assert.rejects(fetchPublicHtml(profile, async () => large), /too large/)
})

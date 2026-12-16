import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveProfile } from './profiles.mjs'
const query = s => new URLSearchParams(s)
test('only explicit routes and parameters are admitted', () => {
  assert.equal(resolveProfile('mangadex', '/manga', query('title=one&limit=25')).origin, 'https://api.mangadex.org')
  assert.equal(resolveProfile('mangadex', '/manga', query('url=http://127.0.0.1')), null)
  assert.equal(resolveProfile('mangadex', '//127.0.0.1/', query('')), null)
  assert.equal(resolveProfile('mangadex', '/manga', query('limit=1000')), null)
  const feed = '/manga/11111111-2222-3333-4444-555555555555/feed'
  assert.ok(resolveProfile('mangadex', feed, query('limit=500')))
  assert.equal(resolveProfile('mangadex', feed, query('limit=501')), null)
  assert.equal(resolveProfile('mangadex', '/manga', query('limit=500')), null)
  assert.equal(resolveProfile('animejara', '/catalogo/', query('q=test')).format, 'html')
  assert.equal(resolveProfile('animejara', '/admin/', query('')), null)
  assert.equal(resolveProfile('animejara', '/anime/name/', query('q=test')), null)
  assert.equal(resolveProfile('webtoon', '/es/search', query('keyword=hola')).origin, 'https://www.webtoons.com')
  assert.equal(resolveProfile('webtoon', '/en/fantasy/title/list', query('title_no=95&page=2')).format, 'html')
  assert.ok(resolveProfile('webtoon', '/en/fantasy/title/ep-1/viewer', query('title_no=95&episode_no=1')))
  assert.equal(resolveProfile('webtoon', '/en/fantasy/title/list', query('title_no=95&url=http://localhost')), null)
  assert.equal(resolveProfile('webtoon', '/en/fantasy/title/list', query('title_no=95&title_no=96')), null)
  assert.equal(resolveProfile('webtoon', '/en/fantasy/title/episode/viewer', query('title_no=95')), null)
})

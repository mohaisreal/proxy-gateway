import test from 'node:test'
import assert from 'node:assert/strict'
import { ResponseCache } from './cache.mjs'
test('cache expires entries and evicts least-recently-used entries within a byte limit', () => {
  let time = 0
  const cache = new ResponseCache({ maxBytes: 20, now: () => time })
  cache.set('a', '123456', 100); cache.set('b', '123456', 100)
  assert.equal(cache.get('a'), '123456')
  cache.set('c', '123456', 100)
  assert.equal(cache.get('b'), undefined)
  assert.equal(cache.get('a'), '123456')
  time = 101
  assert.equal(cache.get('a'), undefined)
  assert.equal(cache.get('c'), undefined)
  assert.equal(cache.bytes, 0)
})

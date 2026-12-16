import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyError } from './logging.mjs'

test('upstream failures are classified without including error details', () => {
  const secret = 'private-query-cookie-and-token'
  assert.equal(classifyError(new Error(`net::ERR_NAME_NOT_RESOLVED ${secret}`)), 'upstream_unreachable')
  assert.equal(classifyError(new Error(`Timeout while loading ${secret}`)), 'upstream_timeout')
  assert.equal(classifyError(new Error(`Upstream returned a challenge or non-JSON response ${secret}`)), 'upstream_challenge')
  assert.equal(classifyError(new Error(secret)), 'upstream_error')
})

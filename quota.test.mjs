import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MonthlyQuota, ALERT_BYTES } from './quota.mjs'

test('quota persists, rejects oversize responses, and resets at the UTC month boundary', () => {
  const dir = mkdtempSync(join(tmpdir(), 'proxy-quota-'))
  try {
    let date = new Date('2026-12-31T23:59:59Z')
    let q = new MonthlyQuota(dir, { limit: 10, now: () => date })
    assert.equal(q.reserve(7), true)
    assert.equal(q.reserve(4), false)
    q = new MonthlyQuota(dir, { limit: 10, now: () => date })
    assert.equal(q.state.bytes, 7)
    assert.equal(q.reserve(3), true)
    assert.equal(q.exhausted(), true)
    date = new Date('2027-01-01T00:00:00Z')
    assert.equal(q.exhausted(), false)
    assert.equal(q.state.bytes, 0)
    assert.equal(new MonthlyQuota(dir, { limit: 10, now: () => date }).state.month, '2027-01')
  } finally { unlinkSync(join(dir, 'monthly-quota.json')); rmdirSync(dir) }
})

test('threshold crossing is logged once and corrupt state fails closed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'proxy-quota-'))
  try {
    const alerts = []
    const options = { now: () => new Date('2026-12-16T00:00:00Z'), onAlert: event => alerts.push(event) }
    const q = new MonthlyQuota(dir, options)
    q.reserve(ALERT_BYTES[0])
    q.reserve(1)
    assert.deepEqual(alerts.map(a => a.threshold), [ALERT_BYTES[0]])
    writeFileSync(join(dir, 'monthly-quota.json'), '{invalid')
    assert.throws(() => new MonthlyQuota(dir, options))
  } finally { unlinkSync(join(dir, 'monthly-quota.json')); rmdirSync(dir) }
})

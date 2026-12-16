import { closeSync, existsSync, fsyncSync, openSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const DEFAULT_QUOTA_BYTES = 4_750_000_000_000
export const ALERT_BYTES = [2_500_000_000_000, 4_000_000_000_000, 4_500_000_000_000]
const monthUTC = date => date.toISOString().slice(0, 7)

export function requireMountedDirectory(dir) {
  if (process.platform !== 'linux') throw new Error('Persistent quota requires a Linux volume')
  const actual = realpathSync(dir)
  const mounted = readFileSync('/proc/self/mountinfo', 'utf8').split('\n').some(line => {
    const parts = line.split(' ')
    return parts[4]?.replace(/\\040/g, ' ').replace(/\\134/g, '\\') === actual
  })
  if (!mounted) throw new Error('Quota directory must be a persistent mounted volume')
}

export class MonthlyQuota {
  constructor(dir, { limit = DEFAULT_QUOTA_BYTES, now = () => new Date(), onAlert = () => {} } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid quota limit')
    this.file = join(dir, 'monthly-quota.json')
    this.temp = join(dir, 'monthly-quota.tmp')
    this.limit = limit
    this.now = now
    this.onAlert = onAlert
    if (existsSync(this.file)) {
      this.state = JSON.parse(readFileSync(this.file, 'utf8'))
      if (!/^\d{4}-\d{2}$/.test(this.state.month) || !Number.isSafeInteger(this.state.bytes) || this.state.bytes < 0) throw new Error('Invalid persisted quota')
    } else {
      this.state = { month: monthUTC(this.now()), bytes: 0 }
      this.persist(this.state)
    }
    this.rollover()
  }
  persist(state) {
    // Reserve usage durably before sending bytes. A crash may overcount, never undercount.
    try {
      writeFileSync(this.temp, JSON.stringify(state), { mode: 0o600 })
      const fd = openSync(this.temp, 'r+')
      try { fsyncSync(fd) } finally { closeSync(fd) }
      renameSync(this.temp, this.file)
      if (process.platform !== 'win32') {
        const dir = openSync(join(this.file, '..'), 'r')
        try { fsyncSync(dir) } finally { closeSync(dir) }
      }
    } catch (error) { this.failed = true; throw error }
  }
  rollover() {
    if (this.failed) throw new Error('Quota storage unavailable')
    const month = monthUTC(this.now())
    if (month < this.state.month) throw new Error('Clock moved before quota period')
    if (month !== this.state.month) {
      const state = { month, bytes: 0 }
      this.persist(state)
      this.state = state
    }
  }
  exhausted() { this.rollover(); return this.state.bytes >= this.limit }
  reserve(bytes) {
    this.rollover()
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error('Invalid response size')
    const previous = this.state.bytes
    if (bytes > this.limit - previous) return false
    const state = { ...this.state, bytes: previous + bytes }
    this.persist(state)
    this.state = state
    for (const threshold of ALERT_BYTES) if (previous < threshold && state.bytes >= threshold) this.onAlert({ month: state.month, bytes: state.bytes, threshold })
    return true
  }
}

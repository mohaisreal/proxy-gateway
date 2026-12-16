import http from 'node:http'
import { isIP } from 'node:net'
import { resolveProfile } from './profiles.mjs'
import { BrowserTransport } from './transport.mjs'
import { log, classifyError } from './logging.mjs'
import { DEFAULT_QUOTA_BYTES, MonthlyQuota, requireMountedDirectory } from './quota.mjs'

const transport = new BrowserTransport()
let quota
try {
  const dir = process.env.QUOTA_STATE_DIR || '/data'
  const limit = process.env.MONTHLY_QUOTA_BYTES ? Number(process.env.MONTHLY_QUOTA_BYTES) : DEFAULT_QUOTA_BYTES
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > DEFAULT_QUOTA_BYTES) throw new Error('Invalid quota limit')
  requireMountedDirectory(dir)
  quota = new MonthlyQuota(dir, { limit, onAlert: fields => log('warn', 'quota_threshold', fields) })
} catch {
  log('error', 'startup_failed', { reason: 'quota_storage_or_config_invalid' })
  process.exit(1)
}
const maxPending = Math.max(1, Math.min(100, Number(process.env.MAX_PENDING) || 20))
let pending = 0
let tail = Promise.resolve()
let lastStart = 0
const inFlight = new Map(), cache = new Map(), clients = new Map()
function send(res, status, body, exempt = false) {
  const json = JSON.stringify(body)
  if (!exempt) {
    try {
      if (!quota.reserve(Buffer.byteLength(json))) {
        res.quotaReason = 'monthly_quota_exceeded'
        setQuotaRetryAfter(res)
        return send(res, 429, { error: 'monthly_quota_exceeded' }, true)
      }
    } catch {
      res.quotaReason = 'quota_storage_unavailable'
      return send(res, 503, { error: 'quota_storage_unavailable' }, true)
    }
  }
  res.responseBytes = Buffer.byteLength(json)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
  res.end(json)
}
function setQuotaRetryAfter(res) {
  const now = new Date()
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  res.setHeader('retry-after', String(Math.max(1, Math.ceil((next - now.getTime()) / 1000))))
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true }, true)
  const started = process.hrtime.bigint()
  const info = { provider: 'unknown', source: 'none', reason: undefined }
  res.on('finish', () => log(res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info', 'request', {
    provider: info.provider, status: res.statusCode, duration_ms: Number((process.hrtime.bigint() - started) / 1000000n),
    response_bytes: res.responseBytes || 0, source: info.source, ...((res.quotaReason || info.reason) ? { reason: res.quotaReason || info.reason } : {}),
  }))
  try {
    if (quota.exhausted()) {
      res.quotaReason = 'monthly_quota_exceeded'
      setQuotaRetryAfter(res)
      return send(res, 429, { error: 'monthly_quota_exceeded' }, true)
    }
  } catch {
    res.quotaReason = 'quota_storage_unavailable'
    return send(res, 503, { error: 'quota_storage_unavailable' }, true)
  }
  if (req.method !== 'GET') { info.reason = 'method_not_allowed'; return send(res, 405, { error: 'Method not allowed' }) }
  const match = url.pathname.match(/^\/v1\/([a-z0-9-]+)(\/.*)$/)
  const profile = match && resolveProfile(match[1], match[2], url.searchParams)
  if (!profile) { info.reason = 'unsupported_request'; return send(res, 400, { error: 'Unsupported provider or request' }) }
  info.provider = match[1]
  // Only enable this behind a proxy that replaces client-supplied headers.
  const forwardedIp = req.headers['x-real-ip']
  const ip = process.env.TRUST_PROXY === 'true' && typeof forwardedIp === 'string' && isIP(forwardedIp)
    ? forwardedIp : req.socket.remoteAddress
  const now = Date.now(), counter = clients.get(ip) || { time: now, count: 0 }
  if (now - counter.time > 60000) { counter.time = now; counter.count = 0 }
  clients.set(ip, counter)
  if (++counter.count > 60) { info.reason = 'client_rate_limit'; return send(res, 429, { error: 'Rate limit' }) }
  for (const [key, value] of clients) if (now - value.time > 120000) clients.delete(key)
  const entry = cache.get(profile.url)
  if (entry && entry.expires > now) { info.source = 'cache'; return send(res, 200, entry.body) }
  for (const [key, value] of cache) if (value.expires <= now) cache.delete(key)
  let task = inFlight.get(profile.url)
  info.source = task ? 'shared' : 'upstream'
  if (!task) {
    if (pending >= maxPending) { info.reason = 'queue_full'; return send(res, 503, { error: 'Gateway busy' }) }
    pending++
    task = tail.then(async () => {
      const delay = Math.max(0, 250 - (Date.now() - lastStart))
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      lastStart = Date.now()
      return transport.request(profile)
    })
    tail = task.catch(() => {})
    inFlight.set(profile.url, task)
    task.finally(() => { pending--; inFlight.delete(profile.url) }).catch(() => {})
  }
  try {
    const result = await task
    if (result.status >= 400) info.reason = result.status === 429 ? 'upstream_rate_limit' : 'upstream_http_error'
    if (result.status === 200) {
      if (cache.size >= 500) cache.delete(cache.keys().next().value)
      cache.set(profile.url, { body: result.body, expires: Date.now() + 30000 })
    }
    send(res, result.status, result.body)
  } catch (error) { info.reason = classifyError(error); send(res, 502, { error: info.reason }) }
})
const port = Number(process.env.PORT) || 8080
server.on('error', () => { log('error', 'server_error', { reason: 'listen_failed' }); process.exitCode = 1 })
server.listen(port, '0.0.0.0', () => log('info', 'startup', { port, max_pending: maxPending, trust_proxy: process.env.TRUST_PROXY === 'true', quota_month: quota.state.month, quota_used_bytes: quota.state.bytes, quota_limit_bytes: quota.limit }))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  log('info', 'shutdown', { signal })
  server.close(async () => { await transport.close(); process.exit(0) })
})

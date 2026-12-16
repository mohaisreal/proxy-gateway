export class ResponseCache {
  constructor({ maxBytes = 32_000_000, maxEntries = 500, now = Date.now } = {}) {
    this.entries = new Map(); this.bytes = 0
    this.maxBytes = maxBytes; this.maxEntries = maxEntries; this.now = now
  }
  delete(key) {
    const entry = this.entries.get(key)
    if (entry) { this.bytes -= entry.bytes; this.entries.delete(key) }
  }
  get(key) {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    if (entry.expires <= this.now()) { this.delete(key); return undefined }
    this.entries.delete(key); this.entries.set(key, entry)
    return entry.body
  }
  set(key, body, ttl) {
    this.delete(key)
    const bytes = Buffer.byteLength(JSON.stringify(body))
    if (bytes > this.maxBytes) return
    while (this.entries.size >= this.maxEntries || this.bytes + bytes > this.maxBytes) this.delete(this.entries.keys().next().value)
    this.entries.set(key, { body, bytes, expires: this.now() + ttl })
    this.bytes += bytes
  }
}

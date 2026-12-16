// Never pass request URLs, headers, IP addresses, response bodies or error text.
export function log(level, event, fields = {}) {
  const record = JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...fields })
  if (level === 'error') console.error(record)
  else console.log(record)
}

export function classifyError(error) {
  const message = String(error?.message || '')
  if (/timeout|timed out/i.test(message)) return 'upstream_timeout'
  if (/challenge or non-JSON/i.test(message)) return 'upstream_challenge'
  if (/response too large/i.test(message)) return 'response_too_large'
  if (/net::ERR_|ECONN|ENOTFOUND|EAI_AGAIN/i.test(message)) return 'upstream_unreachable'
  return 'upstream_error'
}

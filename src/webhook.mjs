export async function postWebhook({ url, token, text, timeoutMs = 30e3 }) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'anthropic-version': '2023-06-01', // Claude Code routines want it, everyone else ignores it
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) {
    const err = new Error(`the webhook answered ${res.status}`)
    if (res.status === 429) err.retryAfterMs = retryAfter(res.headers.get('retry-after'))
    throw err
  }
  return res.json().catch(() => ({}))
}

// Retry-After comes in seconds or as an HTTP date.
export function retryAfter(value, now = Date.now()) {
  if (!value) return 0
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1e3 : Date.parse(value) - now
  return ms > 0 ? ms : 0
}

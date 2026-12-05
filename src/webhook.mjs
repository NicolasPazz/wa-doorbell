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
  if (!res.ok) throw new Error(`the webhook answered ${res.status}`)
  return res.json().catch(() => ({}))
}
